import {
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

export const GROUP_TYPES = ['classroom', 'work', 'friends', 'family', 'team', 'other'] as const;
export type GroupType = (typeof GROUP_TYPES)[number];

export const INVITE_DEFAULT_DAYS = 7; // spec: el código caduca por defecto a los 7 días
const DAY_MS = 86_400_000;

export interface NewGroup {
  name: string;
  type: GroupType;
  centre?: string;
  region: string; // ISO 3166-2 (p. ej. ES-M)
  language: string; // ISO 639-1
  currency: string; // ISO 4217
  /** Fin de vigencia. Por defecto, un año desde hoy. */
  validUntil?: Date;
}

export interface Member {
  uid: string;
  alias: string;
  role: 'admin' | 'member';
  status: 'pending' | 'approved' | 'expelled';
}

/** 128 bits aleatorios en base64url (22 caracteres). Es el propio identificador del documento. */
export function generateInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function newId(db: Firestore): string {
  return doc(collection(db, 'groups')).id;
}

/** Crea el grupo y a su creador como administrador, en una sola escritura atómica. */
export async function createGroup(db: Firestore, uid: string, adminAlias: string, g: NewGroup): Promise<string> {
  const gid = newId(db);
  const now = Date.now();
  const batch = writeBatch(db);
  batch.set(doc(db, 'groups', gid), {
    name: g.name.trim(),
    type: g.type,
    ...(g.centre?.trim() ? { centre: g.centre.trim() } : {}),
    region: g.region,
    language: g.language,
    currency: g.currency.toUpperCase(),
    validFrom: Timestamp.fromMillis(now),
    validUntil: Timestamp.fromDate(g.validUntil ?? new Date(now + 365 * DAY_MS)),
    status: 'active',
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'groups', gid, 'members', uid), {
    uid,
    alias: adminAlias.trim(),
    role: 'admin',
    status: 'approved',
    joinedAt: serverTimestamp(),
  });
  await batch.commit();
  return gid;
}

export async function createInvite(db: Firestore, uid: string, gid: string, days = INVITE_DEFAULT_DAYS): Promise<string> {
  const code = generateInviteCode();
  await setDoc(doc(db, 'invites', code), {
    gid,
    createdBy: uid,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + days * DAY_MS),
    revoked: false,
  });
  return code;
}

export interface InviteInfo {
  code: string;
  expiresAt: Date;
  revoked: boolean;
}

/** Invitaciones de un grupo (solo administradores). */
export async function listInvites(db: Firestore, gid: string): Promise<InviteInfo[]> {
  const snap = await getDocs(query(collection(db, 'invites'), where('gid', '==', gid)));
  return snap.docs.map((d) => ({ code: d.id, expiresAt: d.data().expiresAt.toDate(), revoked: d.data().revoked }));
}

export const revokeInvite = (db: Firestore, code: string) => updateDoc(doc(db, 'invites', code), { revoked: true });

/** Devuelve el grupo al que apunta un código vigente, o null si no existe, caducó o se revocó. */
export async function resolveInvite(db: Firestore, code: string): Promise<string | null> {
  const snap = await getDoc(doc(db, 'invites', code));
  if (!snap.exists()) return null;
  const d = snap.data();
  if (d.revoked || d.expiresAt.toMillis() <= Date.now()) return null;
  return d.gid as string;
}

/** Envía una solicitud de alta con un alias. Queda pendiente hasta que un administrador la apruebe. */
export async function requestToJoin(db: Firestore, uid: string, code: string, alias: string): Promise<string> {
  const gid = await resolveInvite(db, code);
  if (!gid) throw new Error('invite-invalid');
  await setDoc(doc(db, 'groups', gid, 'members', uid), {
    uid,
    alias: alias.trim(),
    role: 'member',
    status: 'pending',
    inviteCode: code,
    requestedAt: serverTimestamp(),
  });
  return gid;
}

export const approveMember = (db: Firestore, gid: string, uid: string) =>
  updateDoc(doc(db, 'groups', gid, 'members', uid), { status: 'approved' });

export const expelMember = (db: Firestore, gid: string, uid: string) =>
  updateDoc(doc(db, 'groups', gid, 'members', uid), { status: 'expelled' });

export const setRole = (db: Firestore, gid: string, uid: string, role: 'admin' | 'member') =>
  updateDoc(doc(db, 'groups', gid, 'members', uid), { role });

export const rejectRequest = (db: Firestore, gid: string, uid: string) => deleteDoc(doc(db, 'groups', gid, 'members', uid));
export const leaveGroup = rejectRequest; // mismo borrado; las reglas distinguen quién puede hacer cada uno

export const archiveGroup = (db: Firestore, gid: string) =>
  updateDoc(doc(db, 'groups', gid), { status: 'archived', archivedAt: serverTimestamp() });

export interface Membership {
  gid: string;
  alias: string;
  role: 'admin' | 'member';
  status: 'pending' | 'approved';
  /** Solo para membresías aprobadas: un pendiente no puede leer el grupo. */
  group?: { name: string; type: GroupType; status: 'active' | 'archived' };
}

/** "Mis grupos": mis membresías (aprobadas y pendientes) y, para las aprobadas, los datos del grupo. */
export async function listMyMemberships(db: Firestore, uid: string): Promise<Membership[]> {
  const snap = await getDocs(query(collectionGroup(db, 'members'), where('uid', '==', uid)));
  const mine = snap.docs
    .map((d) => ({ gid: d.ref.parent.parent!.id, ...(d.data() as Omit<Member, 'uid'>) }))
    .filter((m) => m.status !== 'expelled') as Omit<Membership, 'group'>[];
  return Promise.all(
    mine.map(async (m) => {
      if (m.status !== 'approved') return m;
      const g = await getDoc(doc(db, 'groups', m.gid));
      return g.exists() ? { ...m, group: g.data() as Membership['group'] } : m;
    }),
  );
}

export async function getGroup(db: Firestore, gid: string) {
  const g = await getDoc(doc(db, 'groups', gid));
  return g.exists() ? (g.data() as { name: string; type: GroupType; status: 'active' | 'archived'; centre?: string; currency: string }) : null;
}

export async function listApprovedMembers(db: Firestore, gid: string): Promise<Member[]> {
  const snap = await getDocs(query(collection(db, 'groups', gid, 'members'), where('status', '==', 'approved')));
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<Member, 'uid'>) }));
}

export async function listPendingRequests(db: Firestore, gid: string): Promise<Member[]> {
  const snap = await getDocs(query(collection(db, 'groups', gid, 'members'), where('status', '==', 'pending')));
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<Member, 'uid'>) }));
}
