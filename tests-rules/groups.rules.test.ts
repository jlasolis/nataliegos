import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, collection, collectionGroup, doc, getDoc, getDocs, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  approveMember,
  archiveGroup,
  createGroup,
  createInvite,
  expelMember,
  leaveGroup,
  listApprovedMembers,
  listInvites,
  listMyMemberships,
  listPendingRequests,
  rejectRequest,
  requestToJoin,
  revokeInvite,
  setRole,
  type NewGroup,
} from '../src/lib/groups';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nataliegos-groups-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

// rules-unit-testing tipa el resultado como Firestore de la API compat; en ejecución es el modular.
const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const anon = () => env.unauthenticatedContext().firestore() as unknown as Firestore;

const NEW: NewGroup = { name: 'Clase de 2.º A', type: 'classroom', region: 'ES-M', language: 'es', currency: 'EUR' };

/** Grupo con admin 'admin', invitación válida y un miembro aprobado 'ana'. */
async function setup() {
  const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
  const code = await createInvite(as('admin'), 'admin', gid);
  await requestToJoin(as('ana'), 'ana', code, 'Ana');
  await approveMember(as('admin'), gid, 'ana');
  return { gid, code };
}

/** Escribe una invitación con caducidad/revocación arbitrarias saltándose las reglas (para probar el uso). */
async function seedInvite(gid: string, code: string, o: { expiresInMs: number; revoked: boolean }) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'invites', code), {
      gid,
      createdBy: 'admin',
      createdAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() + o.expiresInMs),
      revoked: o.revoked,
    });
  });
}

describe('crear grupo', () => {
  it('quien crea el grupo queda como administrador aprobado y lo ve', async () => {
    const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    await assertSucceeds(getDoc(doc(as('admin'), 'groups', gid)));
    const members = await listApprovedMembers(as('admin'), gid);
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ uid: 'admin', alias: 'Marta', role: 'admin', status: 'approved' });
  });

  it('exige sesión y un grupo válido', async () => {
    await expect(createGroup(anon(), 'x', 'X', NEW)).rejects.toThrow();
    await expect(createGroup(as('u'), 'u', 'U', { ...NEW, type: 'secreto' as never })).rejects.toThrow();
    await expect(createGroup(as('u'), 'u', 'U', { ...NEW, name: '' })).rejects.toThrow();
  });

  it('nadie puede apuntarse como administrador de un grupo que ya existe', async () => {
    const { gid } = await setup();
    await assertFails(
      setDoc(doc(as('intruso'), 'groups', gid, 'members', 'intruso'), {
        uid: 'intruso',
        alias: 'Yo',
        role: 'admin',
        status: 'approved',
        joinedAt: Timestamp.now(),
      }),
    );
  });
});

describe('visibilidad: grupos invisibles', () => {
  it('no existe forma de listar grupos sin pertenencia previa', async () => {
    await setup();
    await assertFails(getDocs(collection(as('extraño'), 'groups')));
    await assertFails(getDocs(collection(as('admin'), 'groups'))); // ni siquiera un admin lista la colección
  });

  it('un no miembro no lee el grupo ni la lista de participantes', async () => {
    const { gid } = await setup();
    await assertFails(getDoc(doc(as('extraño'), 'groups', gid)));
    await assertFails(listApprovedMembers(as('extraño'), gid));
    await assertFails(getDoc(doc(anon(), 'groups', gid)));
  });

  it('un miembro aprobado lee el grupo y los alias de los aprobados', async () => {
    const { gid } = await setup();
    await assertSucceeds(getDoc(doc(as('ana'), 'groups', gid)));
    const m = await listApprovedMembers(as('ana'), gid);
    expect(m.map((x) => x.alias).sort()).toEqual(['Ana', 'Marta']);
  });
});

describe('mis grupos', () => {
  it('cada uno lista solo sus membresías: aprobadas con datos del grupo, pendientes sin ellos', async () => {
    const { gid } = await setup(); // admin (aprobado) y ana (aprobada)
    const code = await createInvite(as('admin'), 'admin', gid);
    await requestToJoin(as('luis'), 'luis', code, 'Luis');

    const ana = await listMyMemberships(as('ana'), 'ana');
    expect(ana).toHaveLength(1);
    expect(ana[0]).toMatchObject({ gid, status: 'approved', role: 'member', group: { name: 'Clase de 2.º A', status: 'active' } });

    const luis = await listMyMemberships(as('luis'), 'luis');
    expect(luis).toHaveLength(1);
    expect(luis[0]).toMatchObject({ gid, status: 'pending' });
    expect(luis[0].group).toBeUndefined(); // un pendiente no puede leer el grupo
  });

  it('un expulsado deja de verlo en "mis grupos"', async () => {
    const { gid } = await setup();
    await expelMember(as('admin'), gid, 'ana');
    expect(await listMyMemberships(as('ana'), 'ana')).toEqual([]);
  });

  it('nadie puede listar las membresías de otro ni todas', async () => {
    await setup();
    await expect(listMyMemberships(as('extraño'), 'ana')).rejects.toThrow(); // pide las de ana siendo otro
    await assertFails(getDocs(collectionGroup(as('ana'), 'members'))); // sin filtro
  });

  it('un usuario sin grupos recibe una lista vacía', async () => {
    expect(await listMyMemberships(as('nadie'), 'nadie')).toEqual([]);
  });
});

describe('invitaciones', () => {
  it('un código vigente permite enviar una solicitud', async () => {
    const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    const code = await createInvite(as('admin'), 'admin', gid);
    await expect(requestToJoin(as('ana'), 'ana', code, 'Ana')).resolves.toBe(gid);
  });

  it('un código caducado no permite enviar solicitudes', async () => {
    const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    await seedInvite(gid, 'caducado-caducado-caducado', { expiresInMs: -1000, revoked: false });
    await expect(requestToJoin(as('ana'), 'ana', 'caducado-caducado-caducado', 'Ana')).rejects.toThrow();
    // ni saltándose la comprobación del cliente
    await assertFails(
      setDoc(doc(as('ana'), 'groups', gid, 'members', 'ana'), {
        uid: 'ana',
        alias: 'Ana',
        role: 'member',
        status: 'pending',
        inviteCode: 'caducado-caducado-caducado',
        requestedAt: Timestamp.now(),
      }),
    );
  });

  it('un código revocado no permite enviar solicitudes', async () => {
    const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    const code = await createInvite(as('admin'), 'admin', gid);
    await revokeInvite(as('admin'), code);
    await expect(requestToJoin(as('ana'), 'ana', code, 'Ana')).rejects.toThrow();
  });

  it('un código de un grupo no vale para otro', async () => {
    const g1 = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    const g2 = await createGroup(as('otro'), 'otro', 'Luis', NEW);
    const code1 = await createInvite(as('admin'), 'admin', g1);
    await assertFails(
      setDoc(doc(as('ana'), 'groups', g2, 'members', 'ana'), {
        uid: 'ana',
        alias: 'Ana',
        role: 'member',
        status: 'pending',
        inviteCode: code1,
        requestedAt: Timestamp.now(),
      }),
    );
  });

  it('solo los administradores crean y revocan invitaciones', async () => {
    const { gid, code } = await setup();
    await expect(createInvite(as('ana'), 'ana', gid)).rejects.toThrow();
    await expect(revokeInvite(as('ana'), code)).rejects.toThrow();
  });

  it('un administrador lista las invitaciones de su grupo; nadie más, y no hay listado global', async () => {
    const { gid, code } = await setup();
    const own = await listInvites(as('admin'), gid);
    expect(own.map((i) => i.code)).toContain(code);
    await expect(listInvites(as('ana'), gid)).rejects.toThrow(); // miembro no admin
    await expect(listInvites(as('extraño'), gid)).rejects.toThrow();
    await assertFails(getDocs(collection(as('admin'), 'invites'))); // sin filtro por grupo
    const other = await createGroup(as('otro'), 'otro', 'Luis', NEW);
    await expect(listInvites(as('admin'), other)).rejects.toThrow(); // admin de otro grupo
  });

  it('la caducidad no puede pasar de 30 días', async () => {
    const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    await expect(createInvite(as('admin'), 'admin', gid, 31)).rejects.toThrow();
    await expect(createInvite(as('admin'), 'admin', gid, 30)).resolves.toBeTruthy();
  });
});

describe('solicitudes y aprobación', () => {
  it('una solicitud pendiente no da acceso al grupo, pero su autor ve su propio estado', async () => {
    const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    const code = await createInvite(as('admin'), 'admin', gid);
    await requestToJoin(as('ana'), 'ana', code, 'Ana');
    await assertFails(getDoc(doc(as('ana'), 'groups', gid)));
    await assertFails(listApprovedMembers(as('ana'), gid));
    const own = await getDoc(doc(as('ana'), 'groups', gid, 'members', 'ana'));
    expect(own.data()?.status).toBe('pending');
  });

  it('una solicitud no puede auto-aprobarse ni pedir rol de administrador', async () => {
    const gid = await createGroup(as('admin'), 'admin', 'Marta', NEW);
    const code = await createInvite(as('admin'), 'admin', gid);
    const mk = (extra: object) =>
      setDoc(doc(as('ana'), 'groups', gid, 'members', 'ana'), {
        uid: 'ana',
        alias: 'Ana',
        role: 'member',
        status: 'pending',
        inviteCode: code,
        requestedAt: Timestamp.now(),
        ...extra,
      });
    await assertFails(mk({ status: 'approved' }));
    await assertFails(mk({ role: 'admin' }));
    await requestToJoin(as('ana'), 'ana', code, 'Ana');
    await assertFails(updateDoc(doc(as('ana'), 'groups', gid, 'members', 'ana'), { status: 'approved' }));
  });

  it('solo los administradores ven y resuelven las solicitudes pendientes', async () => {
    const { gid } = await setup(); // ana ya aprobada
    const code = await createInvite(as('admin'), 'admin', gid);
    await requestToJoin(as('luis'), 'luis', code, 'Luis');
    expect((await listPendingRequests(as('admin'), gid)).map((m) => m.uid)).toEqual(['luis']);
    await assertFails(listPendingRequests(as('ana'), gid)); // un miembro no ve pendientes
    await expect(approveMember(as('ana'), gid, 'luis')).rejects.toThrow();
    await expect(rejectRequest(as('ana'), gid, 'luis')).rejects.toThrow();
    await rejectRequest(as('admin'), gid, 'luis');
    expect(await listPendingRequests(as('admin'), gid)).toEqual([]);
  });
});

describe('expulsión, roles y salida', () => {
  it('un participante expulsado deja de ver el grupo y no puede volver a solicitar', async () => {
    const { gid, code } = await setup();
    await assertSucceeds(getDoc(doc(as('ana'), 'groups', gid)));
    await expelMember(as('admin'), gid, 'ana');
    await assertFails(getDoc(doc(as('ana'), 'groups', gid)));
    await expect(requestToJoin(as('ana'), 'ana', code, 'Ana')).rejects.toThrow();
    await expect(approveMember(as('admin'), gid, 'ana')).rejects.toThrow(); // expulsión irreversible desde reglas
  });

  it('un miembro no expulsa ni cambia roles; un administrador no se cambia a sí mismo', async () => {
    const { gid } = await setup();
    await expect(expelMember(as('ana'), gid, 'admin')).rejects.toThrow();
    await expect(setRole(as('ana'), gid, 'ana', 'admin')).rejects.toThrow();
    await expect(expelMember(as('admin'), gid, 'admin')).rejects.toThrow();
  });

  it('un administrador puede nombrar a otro administrador', async () => {
    const { gid } = await setup();
    await setRole(as('admin'), gid, 'ana', 'admin');
    await expect(expelMember(as('ana'), gid, 'admin')).resolves.toBeUndefined(); // ahora es admin
  });

  it('un miembro puede salir; un administrador no puede salir sin dejar relevo', async () => {
    const { gid } = await setup();
    await leaveGroup(as('ana'), gid, 'ana');
    await assertFails(getDoc(doc(as('ana'), 'groups', gid)));
    await expect(leaveGroup(as('admin'), gid, 'admin')).rejects.toThrow();
  });
});

describe('archivo', () => {
  it('un administrador archiva el grupo y queda en solo lectura', async () => {
    const { gid } = await setup();
    await expect(archiveGroup(as('ana'), gid)).rejects.toThrow();
    await archiveGroup(as('admin'), gid);
    // sigue legible para los miembros
    expect((await getDoc(doc(as('ana'), 'groups', gid))).data()?.status).toBe('archived');
    // pero no se admite nada nuevo
    await expect(createInvite(as('admin'), 'admin', gid)).rejects.toThrow();
    await expect(updateDoc(doc(as('admin'), 'groups', gid), { name: 'Otro' })).rejects.toThrow();
    await expect(setRole(as('admin'), gid, 'ana', 'admin')).rejects.toThrow();
    await expect(leaveGroup(as('ana'), gid, 'ana')).rejects.toThrow();
  });

  it('no se puede borrar un grupo directamente', async () => {
    const { gid } = await setup();
    await assertFails(
      env.authenticatedContext('admin').firestore().doc(`groups/${gid}`).delete(),
    );
  });
});
