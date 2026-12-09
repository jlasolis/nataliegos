import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, collectionGroup, doc, getDocs, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { approveMember, createGroup, createInvite, requestToJoin, type NewGroup } from '../src/lib/groups';
import { createEvent } from '../src/lib/events';
import { generateIdentityKeys } from '../src/lib/crypto';
import {
  addOption,
  cancelPot,
  closePot,
  getPot,
  listOptions,
  listPledges,
  markReceived,
  openPot,
  pledge,
  proposePot,
  publishTotals,
  removeCancelledPot,
  tallyVotes,
  vote,
  type NewPot,
} from '../src/lib/pots';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nataliegos-pots-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const NEW: NewGroup = { name: 'Clase', type: 'classroom', region: 'ES-M', language: 'es', currency: 'EUR' };
const WEEK = new Date(Date.now() + 7 * 86_400_000);
const POT: NewPot = { model: 'free', currency: 'EUR', deadline: WEEK, leftover: 'upgrade' };
const USERS = ['ana', 'beto', 'carla', 'dani', 'eva'];

async function join(gid: string, uid: string) {
  const code = await createInvite(as('admin'), 'admin', gid);
  await requestToJoin(as(uid), uid, code, uid);
  await approveMember(as('admin'), gid, uid);
}

/** Grupo con admin y 5 miembros; evento en modo anfitrión (homenajeada: ana) al que se invita a todos. */
async function setup(mode: 'host' | 'surprise' = 'host') {
  const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
  for (const u of USERS) await join(gid, u);
  const eid = await createEvent(as('admin'), gid, 'admin', {
    honoree: { name: 'Ana', day: 5, month: 3, ageRange: '30-49', uid: 'ana' },
    mode,
    date: WEEK,
    place: 'Casa',
    inviteUids: ['admin', ...USERS],
  });
  const keys = await generateIdentityKeys(); // claves del gestor (beto)
  return { gid, eid, keys };
}

/** Escribe el bote saltándose las reglas (para probar fases que exigen que pase el tiempo). */
async function seedPot(gid: string, eid: string, keys: { publicKeyJwk: JsonWebKey }, o: Record<string, unknown> = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'groups', gid, 'events', eid, 'pot', 'main'), {
      managerUid: 'beto',
      managerPublicKey: keys.publicKeyJwk,
      model: 'free',
      currency: 'EUR',
      deadline: Timestamp.fromDate(WEEK),
      leftover: 'upgrade',
      status: 'voting',
      votingEndsAt: Timestamp.fromMillis(Date.now() - 1000),
      createdAt: Timestamp.now(),
      ...o,
    });
  });
}

const OPT = { title: 'Lego', category: 'toys' as const, estimatedCents: 4999 };

describe('opciones de regalo', () => {
  it('cualquier invitado propone; un no invitado o datos inválidos no', async () => {
    const { gid, eid } = await setup();
    await addOption(as('beto'), gid, eid, 'beto', { ...OPT, link: 'https://ejemplo.es/lego' });
    expect(await listOptions(as('carla'), gid, eid)).toHaveLength(1);
    await expect(addOption(as('beto'), gid, eid, 'beto', { ...OPT, category: 'armas' as never })).rejects.toThrow();
    await expect(addOption(as('beto'), gid, eid, 'beto', { ...OPT, link: 'javascript:alert(1)' })).rejects.toThrow();
    await expect(addOption(as('beto'), gid, eid, 'carla', OPT)).rejects.toThrow(); // proposedBy ajeno
    await expect(addOption(as('extraño'), gid, eid, 'extraño', OPT)).rejects.toThrow();
  });

  it('en modo sorpresa la homenajeada no ve ni propone opciones', async () => {
    const { gid, eid } = await setup('surprise');
    await addOption(as('beto'), gid, eid, 'beto', OPT);
    await expect(listOptions(as('ana'), gid, eid)).rejects.toThrow();
    await expect(addOption(as('ana'), gid, eid, 'ana', OPT)).rejects.toThrow();
  });
});

describe('proponerse como gestor', () => {
  it('un participante se ofrece; el homenajeado y los no invitados no', async () => {
    const { gid, eid, keys } = await setup();
    await expect(proposePot(as('ana'), gid, eid, 'ana', keys.publicKeyJwk, POT)).rejects.toThrow();
    await expect(proposePot(as('extraño'), gid, eid, 'extraño', keys.publicKeyJwk, POT)).rejects.toThrow();
    await proposePot(as('beto'), gid, eid, 'beto', keys.publicKeyJwk, POT);
    expect(await getPot(as('carla'), gid, eid)).toMatchObject({ managerUid: 'beto', status: 'voting', leftover: 'upgrade' });
  });

  it('exige regla de sobrante, objetivo en cuota igual, clave pública sin parte privada y votación ≤ 48 h', async () => {
    const { gid, eid, keys } = await setup();
    const p = (o: Partial<NewPot>) => proposePot(as('beto'), gid, eid, 'beto', keys.publicKeyJwk, { ...POT, ...o });
    await expect(p({ leftover: 'quedarmelo' as never })).rejects.toThrow();
    await expect(p({ model: 'equal' })).rejects.toThrow(); // sin objetivo
    await expect(p({ votingHours: 50 })).rejects.toThrow();
    await expect(p({ deadline: new Date(Date.now() - 1000) })).rejects.toThrow();
    const priv = await crypto.subtle.exportKey('jwk', (await generateIdentityKeys()).privateKey);
    await expect(proposePot(as('beto'), gid, eid, 'beto', priv, POT)).rejects.toThrow();
    await p({ model: 'equal', targetCents: 6000 });
  });

  it('tolera un reloj del dispositivo algo adelantado (48 h + unos minutos)', async () => {
    const { gid, eid, keys } = await setup();
    await proposePot(as('beto'), gid, eid, 'beto', keys.publicKeyJwk, { ...POT, votingHours: 48 + 5 / 60 });
  });

  it('la regla de sobrante y el modelo no se pueden cambiar después', async () => {
    const { gid, eid, keys } = await setup();
    await proposePot(as('beto'), gid, eid, 'beto', keys.publicKeyJwk, POT);
    const ref = doc(as('beto'), 'groups', gid, 'events', eid, 'pot', 'main');
    await assertFails(updateDoc(ref, { leftover: 'refund' }));
    await assertFails(updateDoc(ref, { model: 'equal' }));
    await assertFails(updateDoc(ref, { managerUid: 'carla' }));
  });
});

describe('votación de opción', () => {
  it('un voto por persona, sin identificador, y el homenajeado no vota', async () => {
    const { gid, eid, keys } = await setup();
    await addOption(as('beto'), gid, eid, 'beto', OPT);
    const oid = (await listOptions(as('beto'), gid, eid))[0]!.id;
    await proposePot(as('beto'), gid, eid, 'beto', keys.publicKeyJwk, POT);
    await vote(as('carla'), gid, eid, 'carla', oid);
    await expect(vote(as('carla'), gid, eid, 'carla', oid)).rejects.toThrow(); // segundo voto
    await expect(vote(as('ana'), gid, eid, 'ana', oid)).rejects.toThrow(); // homenajeada
    await expect(vote(as('carla'), gid, eid, 'dani', oid)).rejects.toThrow(); // por otro
    await expect(vote(as('dani'), gid, eid, 'dani', 'inexistente')).rejects.toThrow();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const votes = await getDocs(collectionGroup(ctx.firestore(), 'votes'));
      expect(votes.docs.map((d) => Object.keys(d.data()))).toEqual([['oid']]); // sin uid ni fecha
    });
  });

  it('los resultados no se leen hasta que termina la votación, y solo los lee el gestor', async () => {
    const { gid, eid, keys } = await setup();
    await addOption(as('beto'), gid, eid, 'beto', OPT);
    const oid = (await listOptions(as('beto'), gid, eid))[0]!.id;
    await proposePot(as('beto'), gid, eid, 'beto', keys.publicKeyJwk, POT);
    await vote(as('carla'), gid, eid, 'carla', oid);
    await expect(tallyVotes(as('beto'), gid, eid)).rejects.toThrow(); // aún en plazo
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'groups', gid, 'events', eid, 'pot', 'main'), { votingEndsAt: Timestamp.fromMillis(Date.now() - 1000) });
    });
    expect(await tallyVotes(as('beto'), gid, eid)).toEqual([{ oid, votes: 1 }]);
    await expect(tallyVotes(as('carla'), gid, eid)).rejects.toThrow();
    await expect(vote(as('dani'), gid, eid, 'dani', oid)).rejects.toThrow(); // fuera de plazo
  });

  it('el bote no se abre antes de que termine la votación ni sin una opción existente', async () => {
    const { gid, eid, keys } = await setup();
    await addOption(as('beto'), gid, eid, 'beto', OPT);
    const oid = (await listOptions(as('beto'), gid, eid))[0]!.id;
    await proposePot(as('beto'), gid, eid, 'beto', keys.publicKeyJwk, POT);
    await expect(openPot(as('beto'), gid, eid, oid)).rejects.toThrow();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'groups', gid, 'events', eid, 'pot', 'main'), { votingEndsAt: Timestamp.fromMillis(Date.now() - 1000) });
    });
    await expect(openPot(as('beto'), gid, eid, 'fantasma')).rejects.toThrow();
    await expect(openPot(as('carla'), gid, eid, oid)).rejects.toThrow(); // no es el gestor
    await openPot(as('beto'), gid, eid, oid);
    expect(await getPot(as('carla'), gid, eid)).toMatchObject({ status: 'open', chosenOid: oid });
  });
});

describe('aportaciones cifradas', () => {
  async function openPotWith(model: Partial<NewPot> = {}) {
    const s = await setup();
    await addOption(as('beto'), s.gid, s.eid, 'beto', OPT);
    const oid = (await listOptions(as('beto'), s.gid, s.eid))[0]!.id;
    await seedPot(s.gid, s.eid, s.keys, { status: 'open', chosenOid: oid, ...model });
    return s;
  }

  it('un volcado completo no relaciona participante e importe', async () => {
    const { gid, eid, keys } = await openPotWith();
    await pledge(as('carla'), gid, eid, 'carla', keys.publicKeyJwk, 'Carla', 1234);
    await pledge(as('dani'), gid, eid, 'dani', keys.publicKeyJwk, 'Dani', 2000);
    await pledge(as('eva'), gid, eid, 'eva', keys.publicKeyJwk, 'Eva', 777);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const dump = await getDocs(collectionGroup(ctx.firestore(), 'pledges'));
      for (const d of dump.docs) {
        expect(Object.keys(d.data()).sort()).toEqual(['sealed', 'status']); // ni uid ni marca de tiempo
        const text = JSON.stringify(d.data());
        for (const secret of ['1234', '2000', '777', 'Carla', 'Dani', 'Eva', 'carla', 'dani', 'eva']) {
          expect(atob(d.data().sealed)).not.toContain(secret);
          expect(text).not.toContain(`"${secret}"`);
        }
      }
      const receipts = await getDocs(collectionGroup(ctx.firestore(), 'pledgeReceipts'));
      for (const r of receipts.docs) expect(Object.keys(r.data())).toEqual(['uid']); // sin referencia a la aportación
    });
  });

  it('el gestor abre los sobres; nadie más los lee', async () => {
    const { gid, eid, keys } = await openPotWith();
    await pledge(as('carla'), gid, eid, 'carla', keys.publicKeyJwk, 'Carla', 1234);
    const { pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey);
    expect(pledges).toMatchObject([{ alias: 'Carla', cents: 1234, status: 'pending' }]);
    await expect(listPledges(as('carla'), gid, eid, keys.privateKey)).rejects.toThrow();
    await expect(listPledges(as('admin'), gid, eid, keys.privateKey)).rejects.toThrow();
    await expect(listPledges(as('ana'), gid, eid, keys.privateKey)).rejects.toThrow();
  });

  it('un compromiso por persona; el homenajeado y los no invitados no aportan', async () => {
    const { gid, eid, keys } = await openPotWith();
    await pledge(as('carla'), gid, eid, 'carla', keys.publicKeyJwk, 'Carla', 1000);
    await expect(pledge(as('carla'), gid, eid, 'carla', keys.publicKeyJwk, 'Carla', 5000)).rejects.toThrow();
    await expect(pledge(as('ana'), gid, eid, 'ana', keys.publicKeyJwk, 'Ana', 1000)).rejects.toThrow();
    await expect(pledge(as('extraño'), gid, eid, 'extraño', keys.publicKeyJwk, 'X', 1000)).rejects.toThrow();
    await expect(pledge(as('dani'), gid, eid, 'carla', keys.publicKeyJwk, 'Dani', 1000)).rejects.toThrow(); // con el recibo de otro
  });

  it('no se aporta en votación, tras el plazo ni con el bote cerrado', async () => {
    const { gid, eid, keys } = await setup();
    await seedPot(gid, eid, keys, { status: 'voting' });
    await expect(pledge(as('carla'), gid, eid, 'carla', keys.publicKeyJwk, 'Carla', 1000)).rejects.toThrow();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'groups', gid, 'events', eid, 'pot', 'main'), { status: 'open', deadline: Timestamp.fromMillis(Date.now() - 1000) });
    });
    await expect(pledge(as('carla'), gid, eid, 'carla', keys.publicKeyJwk, 'Carla', 1000)).rejects.toThrow();
  });

  it('el total no se publica con menos de 3 aportaciones y sí con 3', async () => {
    const { gid, eid, keys } = await openPotWith();
    for (const [u, c] of [['carla', 1000], ['dani', 2000]] as const) await pledge(as(u), gid, eid, u, keys.publicKeyJwk, u, c);
    let { pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey);
    for (const p of pledges) await markReceived(as('beto'), gid, eid, p.id);
    ({ pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey));
    await publishTotals(as('beto'), gid, eid, pledges);
    const pot2 = await getPot(as('carla'), gid, eid);
    expect(pot2?.publishedCount).toBe(2);
    expect(pot2?.publishedTotalCents).toBeUndefined(); // el cliente no lo escribe
    // Saltándose el cliente, la regla también lo impide.
    await assertFails(updateDoc(doc(as('beto'), 'groups', gid, 'events', eid, 'pot', 'main'), { publishedCount: 2, publishedTotalCents: 3000 }));
    await pledge(as('eva'), gid, eid, 'eva', keys.publicKeyJwk, 'Eva', 500);
    ({ pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey));
    for (const p of pledges.filter((x) => x.status === 'pending')) await markReceived(as('beto'), gid, eid, p.id);
    ({ pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey));
    await publishTotals(as('beto'), gid, eid, pledges);
    expect(await getPot(as('carla'), gid, eid)).toMatchObject({ publishedCount: 3, publishedTotalCents: 3500 });
  });

  it('solo el gestor marca recibidas', async () => {
    const { gid, eid, keys } = await openPotWith();
    await pledge(as('carla'), gid, eid, 'carla', keys.publicKeyJwk, 'Carla', 1000);
    const { pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey);
    await expect(markReceived(as('carla'), gid, eid, pledges[0]!.id)).rejects.toThrow();
    await markReceived(as('beto'), gid, eid, pledges[0]!.id);
  });
});

describe('cierre, cancelación y purga', () => {
  async function withPledges() {
    const s = await setup();
    await addOption(as('beto'), s.gid, s.eid, 'beto', OPT);
    const oid = (await listOptions(as('beto'), s.gid, s.eid))[0]!.id;
    await vote(as('carla'), s.gid, s.eid, 'carla', oid).catch(() => {});
    await seedPot(s.gid, s.eid, s.keys, { status: 'open', chosenOid: oid });
    for (const [u, c] of [['carla', 1000], ['dani', 2000], ['eva', 500]] as const) await pledge(as(u), s.gid, s.eid, u, s.keys.publicKeyJwk, u, c);
    return s;
  }
  const counts = async () => {
    const out: Record<string, number> = {};
    for (const n of ['pledges', 'pledgeReceipts', 'votes', 'voteReceipts']) {
      await env.withSecurityRulesDisabled(async (ctx) => {
        out[n] = (await getDocs(collectionGroup(ctx.firestore(), n))).size;
      });
    }
    return out;
  };

  it('al cerrar queda el total y no queda ningún sobre ni voto', async () => {
    const { gid, eid, keys } = await withPledges();
    const { pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey);
    for (const p of pledges) await markReceived(as('beto'), gid, eid, p.id);
    const received = (await listPledges(as('beto'), gid, eid, keys.privateKey)).pledges;
    await closePot(as('beto'), gid, eid, received);
    expect(await getPot(as('carla'), gid, eid)).toMatchObject({ status: 'closed', publishedCount: 3, publishedTotalCents: 3500 });
    expect(await counts()).toEqual({ pledges: 0, pledgeReceipts: 0, votes: 0, voteReceipts: 0 });
  });

  it('cerrar con menos de 3 no publica total; un bote cerrado no se reabre', async () => {
    const { gid, eid, keys } = await withPledges();
    const { pledges } = await listPledges(as('beto'), gid, eid, keys.privateKey);
    await closePot(as('beto'), gid, eid, pledges.slice(0, 2));
    const pot = await getPot(as('carla'), gid, eid);
    expect(pot?.publishedCount).toBe(2);
    expect(pot?.publishedTotalCents).toBeUndefined();
    await assertFails(updateDoc(doc(as('beto'), 'groups', gid, 'events', eid, 'pot', 'main'), { status: 'open' }));
  });

  it('el gestor cancela y se purga; un administrador también puede cancelar', async () => {
    const a = await withPledges();
    await cancelPot(as('beto'), a.gid, a.eid);
    expect(await counts()).toEqual({ pledges: 0, pledgeReceipts: 0, votes: 0, voteReceipts: 0 });
    await env.clearFirestore();
    const b = await withPledges();
    await expect(cancelPot(as('carla'), b.gid, b.eid)).rejects.toThrow();
    await cancelPot(as('admin'), b.gid, b.eid);
    expect(await counts()).toEqual({ pledges: 0, pledgeReceipts: 0, votes: 0, voteReceipts: 0 });
  });

  it('tras cancelar, otro participante abre un bote nuevo con otro gestor', async () => {
    const { gid, eid, keys } = await withPledges();
    await expect(removeCancelledPot(as('carla'), gid, eid)).rejects.toThrow(); // aún no está cancelado
    await cancelPot(as('beto'), gid, eid);
    await removeCancelledPot(as('carla'), gid, eid);
    const k2 = await generateIdentityKeys();
    await proposePot(as('carla'), gid, eid, 'carla', k2.publicKeyJwk, POT);
    expect(await getPot(as('dani'), gid, eid)).toMatchObject({ managerUid: 'carla', status: 'voting' });
    void keys;
  });
});
