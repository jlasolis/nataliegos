import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, Timestamp, updateDoc, type Firestore } from 'firebase/firestore';
import { approveMember, createGroup, createInvite, requestToJoin, type NewGroup } from '../src/lib/groups';
import {
  cancelEvent,
  createEvent,
  getEvent,
  inviteMissing,
  listInvitations,
  listMyEvents,
  respond,
  type NewEvent,
} from '../src/lib/events';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nataliegos-events-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;

const NEW: NewGroup = { name: 'Clase', type: 'classroom', region: 'ES-M', language: 'es', currency: 'EUR' };
const WHEN = new Date(Date.now() + 7 * 86_400_000);

async function join(gid: string, uid: string) {
  const code = await createInvite(as('admin'), 'admin', gid);
  await requestToJoin(as(uid), uid, code, uid);
  await approveMember(as('admin'), gid, uid);
}

/** Grupo con admin, ana, beto y carla (aprobados). */
async function setup(extra: string[] = []) {
  const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
  for (const u of ['ana', 'beto', 'carla', ...extra]) await join(gid, u);
  return gid;
}

const ev = (o: Partial<NewEvent> = {}): NewEvent => ({
  honoree: { name: 'Ana', day: 5, month: 3, ageRange: '30-49' },
  mode: 'host',
  date: WHEN,
  place: 'Casa de Marta',
  inviteUids: ['admin', 'ana', 'beto', 'carla'],
  ...o,
});

describe('crear evento', () => {
  it('un miembro crea el evento y los invitados lo ven en "mis eventos"', async () => {
    const gid = await setup();
    const eid = await createEvent(as('beto'), gid, 'beto', ev({ inviteUids: ['beto', 'ana', 'carla'] }));
    expect((await listMyEvents(as('ana'), 'ana')).map((e) => e.eid)).toEqual([eid]);
    expect(await getEvent(as('carla'), gid, eid)).toMatchObject({ place: 'Casa de Marta', mode: 'host' });
    expect(await listMyEvents(as('admin'), 'admin')).toHaveLength(0); // no invitado
  });

  it('un no miembro no puede crear eventos', async () => {
    const gid = await setup();
    await expect(createEvent(as('extraño'), gid, 'extraño', ev({ inviteUids: ['extraño'] }))).rejects.toThrow();
  });

  it('no admite homenajeado con apellidos, año o foto ni fecha pasada', async () => {
    const gid = await setup();
    const base = {
      honoree: { name: 'Ana', day: 5, month: 3, ageRange: '30-49', isMinor: false },
      mode: 'host',
      date: Timestamp.fromDate(WHEN),
      place: 'x',
      excludedUids: [],
      invitedAll: true,
      status: 'active',
      createdBy: 'ana',
      createdAt: new Date(),
    };
    const ref = doc(collection(as('ana'), 'groups', gid, 'events'));
    const bad = (o: object) => assertFails(setDoc(ref, { ...base, ...o, createdAt: Timestamp.now() } as never));
    await bad({ honoree: { ...base.honoree, year: 1980 } });
    await bad({ honoree: { ...base.honoree, photo: 'x' } });
    await bad({ honoree: { ...base.honoree, day: 40 } });
    await bad({ honoree: { ...base.honoree, isMinor: true } }); // incoherente con el tramo
    await bad({ date: Timestamp.fromMillis(Date.now() - 1000) });
  });

  it('el homenajeado con cuenta debe ser miembro del grupo', async () => {
    const gid = await setup();
    await expect(
      createEvent(as('ana'), gid, 'ana', ev({ honoree: { name: 'X', day: 1, month: 1, ageRange: '18-29', uid: 'fantasma' } })),
    ).rejects.toThrow();
  });
});

describe('modo sorpresa', () => {
  const surprise = (uids = ['admin', 'beto', 'carla']) =>
    ev({ mode: 'surprise', honoree: { name: 'Ana', day: 5, month: 3, ageRange: '30-49', uid: 'ana' }, inviteUids: [...uids, 'ana'] });

  it('el homenajeado queda excluido: ni invitación, ni lectura por URL directa, ni lista', async () => {
    const gid = await setup();
    const eid = await createEvent(as('admin'), gid, 'admin', surprise());
    await assertFails(getDoc(doc(as('ana'), 'groups', gid, 'events', eid)));
    expect(await listMyEvents(as('ana'), 'ana')).toHaveLength(0);
    expect(await getEvent(as('beto'), gid, eid)).not.toBeNull();
  });

  it('el creador no puede invitar al excluido después', async () => {
    const gid = await setup();
    const eid = await createEvent(as('admin'), gid, 'admin', surprise());
    await expect(inviteMissing(as('admin'), gid, eid, ['ana'])).rejects.toThrow();
  });

  it('el homenajeado no puede crear su propia sorpresa', async () => {
    const gid = await setup();
    await expect(createEvent(as('ana'), gid, 'ana', surprise())).rejects.toThrow();
  });

  it('en modo sorpresa sin cuenta del homenajeado no hay excluidos', async () => {
    const gid = await setup();
    const eid = await createEvent(as('admin'), gid, 'admin', ev({ mode: 'surprise' }));
    expect(await getEvent(as('ana'), gid, eid)).not.toBeNull();
  });
});

describe('acceso', () => {
  it('un miembro no invitado no accede por URL directa', async () => {
    const gid = await setup();
    const eid = await createEvent(as('ana'), gid, 'ana', ev({ inviteUids: ['ana', 'beto'] }));
    await assertFails(getDoc(doc(as('carla'), 'groups', gid, 'events', eid)));
    await assertFails(getDocs(collection(as('carla'), 'groups', gid, 'events')));
  });

  it('un invitado expulsado pierde el acceso', async () => {
    const gid = await setup();
    const eid = await createEvent(as('ana'), gid, 'ana', ev({ inviteUids: ['ana', 'beto'] }));
    const { expelMember } = await import('../src/lib/groups');
    await expelMember(as('admin'), gid, 'beto');
    await assertFails(getDoc(doc(as('beto'), 'groups', gid, 'events', eid)));
  });

  it('no se puede fingir la propia consulta de eventos de otra persona', async () => {
    const gid = await setup();
    await createEvent(as('ana'), gid, 'ana', ev({ inviteUids: ['ana', 'beto'] }));
    await expect(listMyEvents(as('carla'), 'beto')).rejects.toThrow();
  });
});

describe('RSVP', () => {
  it('el invitado responde sí/no/quizá con asistentes y el creador lo ve', async () => {
    const gid = await setup();
    const eid = await createEvent(as('ana'), gid, 'ana', ev());
    await respond(as('beto'), gid, eid, 'beto', 'yes', 3);
    await respond(as('carla'), gid, eid, 'carla', 'no', 0);
    const inv = await listInvitations(as('ana'), gid, eid);
    expect(inv.find((i) => i.uid === 'beto')).toMatchObject({ response: 'yes', attendees: 3 });
    expect(inv.find((i) => i.uid === 'carla')).toMatchObject({ response: 'no', attendees: 0 });
  });

  it('cada invitado solo ve su respuesta; no puede responder por otro', async () => {
    const gid = await setup();
    const eid = await createEvent(as('ana'), gid, 'ana', ev());
    await expect(listInvitations(as('beto'), gid, eid)).rejects.toThrow();
    await expect(respond(as('beto'), gid, eid, 'carla', 'yes', 1)).rejects.toThrow();
  });

  it('valida asistentes (1..20 si viene, 0 si no) y no deja tocar otros campos', async () => {
    const gid = await setup();
    const eid = await createEvent(as('ana'), gid, 'ana', ev());
    await expect(respond(as('beto'), gid, eid, 'beto', 'yes', 0)).rejects.toThrow();
    await expect(respond(as('beto'), gid, eid, 'beto', 'yes', 21)).rejects.toThrow();
    await assertFails(
      updateDoc(doc(as('beto'), 'groups', gid, 'events', eid, 'invitations', 'beto'), { uid: 'otro', response: 'yes', attendees: 1, respondedAt: Timestamp.now() }),
    );
  });

  it('no se responde a un evento cancelado', async () => {
    const gid = await setup();
    const eid = await createEvent(as('ana'), gid, 'ana', ev());
    await cancelEvent(as('ana'), gid, eid);
    await expect(respond(as('beto'), gid, eid, 'beto', 'yes', 1)).rejects.toThrow();
  });
});

describe('gestión del evento', () => {
  it('solo el creador cancela o cambia lugar; modo y homenajeado son inmutables; no se borra', async () => {
    const gid = await setup();
    const eid = await createEvent(as('ana'), gid, 'ana', ev());
    const ref = (u: string) => doc(as(u), 'groups', gid, 'events', eid);
    await assertFails(updateDoc(ref('beto'), { place: 'Otro' }));
    await assertFails(updateDoc(ref('beto'), { status: 'cancelled' }));
    await assertFails(updateDoc(ref('ana'), { mode: 'surprise' }));
    await assertFails(updateDoc(ref('ana'), { 'honoree.name': 'Otra' }));
    await assertFails(updateDoc(ref('ana'), { excludedUids: ['beto'] }));
    await assertSucceeds(updateDoc(ref('ana'), { place: 'Parque' }));
    await assertSucceeds(cancelEvent(as('ana'), gid, eid));
  });

  it('el creador invita después a quien entró tarde', async () => {
    const gid = await setup(['tarde']);
    const eid = await createEvent(as('ana'), gid, 'ana', ev({ inviteUids: ['ana'] }));
    await inviteMissing(as('ana'), gid, eid, ['beto', 'tarde']);
    expect(await getEvent(as('tarde'), gid, eid)).not.toBeNull();
    await expect(inviteMissing(as('beto'), gid, eid, ['carla'])).rejects.toThrow();
  });
});

describe('límites', () => {
  it('invitar a 40 miembros en un solo lote cabe en los límites de las reglas', async () => {
    const extra = Array.from({ length: 37 }, (_, i) => `u${i}`);
    const gid = await setup(extra);
    const all = ['admin', 'ana', 'beto', 'carla', ...extra];
    const eid = await createEvent(as('ana'), gid, 'ana', ev({ inviteUids: all }));
    expect(await listInvitations(as('ana'), gid, eid)).toHaveLength(all.length);
  }, 120_000);
});
