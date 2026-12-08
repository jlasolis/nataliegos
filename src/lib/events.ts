import {
  Timestamp,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  query,
  collection,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

export const AGE_RANGES = ['0-3', '4-12', '13-17', '18-29', '30-49', '50-64', '65+'] as const;
export type AgeRange = (typeof AGE_RANGES)[number];
export type EventMode = 'host' | 'surprise';
export type Response = 'pending' | 'yes' | 'no' | 'maybe';

export const isMinorRange = (r: AgeRange) => r === '0-3' || r === '4-12' || r === '13-17';

export interface NewEvent {
  honoree: { name: string; day: number; month: number; ageRange: AgeRange; uid?: string };
  mode: EventMode;
  date: Date;
  place: string;
  message?: string;
  /** uids de miembros aprobados a invitar (incluye a quien crea). Los excluidos se descartan. */
  inviteUids: string[];
}

export interface EventDoc {
  id: string;
  gid: string;
  honoree: { name: string; day: number; month: number; ageRange: AgeRange; isMinor: boolean; uid?: string };
  mode: EventMode;
  date: Date;
  place: string;
  message?: string;
  status: 'active' | 'cancelled';
  createdBy: string;
}

export interface Invitation {
  uid: string;
  response: Response;
  attendees: number;
}

export interface MyEvent {
  gid: string;
  eid: string;
  response: Response;
}

function toEvent(gid: string, id: string, d: Record<string, any>): EventDoc {
  return {
    id,
    gid,
    honoree: d.honoree,
    mode: d.mode,
    date: (d.date as Timestamp).toDate(),
    place: d.place,
    ...(d.message ? { message: d.message } : {}),
    status: d.status,
    createdBy: d.createdBy,
  };
}

/** Crea el evento y una invitación por persona en una sola escritura atómica. */
export async function createEvent(db: Firestore, gid: string, uid: string, e: NewEvent): Promise<string> {
  const h = e.honoree;
  const excluded = e.mode === 'surprise' && h.uid ? [h.uid] : [];
  const ref = doc(collection(db, 'groups', gid, 'events'));
  const batch = writeBatch(db);
  batch.set(ref, {
    honoree: {
      name: h.name.trim(),
      day: h.day,
      month: h.month,
      ageRange: h.ageRange,
      isMinor: isMinorRange(h.ageRange),
      ...(h.uid ? { uid: h.uid } : {}),
    },
    mode: e.mode,
    date: Timestamp.fromDate(e.date),
    place: e.place.trim(),
    ...(e.message?.trim() ? { message: e.message.trim() } : {}),
    excludedUids: excluded,
    invitedAll: true,
    status: 'active',
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
  for (const u of new Set(e.inviteUids)) {
    if (excluded.includes(u)) continue;
    batch.set(doc(db, 'groups', gid, 'events', ref.id, 'invitations', u), {
      uid: u,
      response: 'pending',
      attendees: 0,
      invitedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return ref.id;
}

/** Añade invitaciones a quien falta (p. ej. miembros que entraron después). Solo el creador. */
export async function inviteMissing(db: Firestore, gid: string, eid: string, uids: string[]): Promise<void> {
  const batch = writeBatch(db);
  for (const u of uids) {
    batch.set(doc(db, 'groups', gid, 'events', eid, 'invitations', u), {
      uid: u,
      response: 'pending',
      attendees: 0,
      invitedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function getEvent(db: Firestore, gid: string, eid: string): Promise<EventDoc | null> {
  const s = await getDoc(doc(db, 'groups', gid, 'events', eid));
  return s.exists() ? toEvent(gid, eid, s.data()) : null;
}

/** Eventos a los que tengo invitación (no hay forma de listar eventos ajenos). */
export async function listMyEvents(db: Firestore, uid: string): Promise<MyEvent[]> {
  const snap = await getDocs(query(collectionGroup(db, 'invitations'), where('uid', '==', uid)));
  return snap.docs.map((d) => ({
    gid: d.ref.parent.parent!.parent.parent!.id,
    eid: d.ref.parent.parent!.id,
    response: d.data().response as Response,
  }));
}

export async function getMyInvitation(db: Firestore, gid: string, eid: string, uid: string): Promise<Invitation | null> {
  const s = await getDoc(doc(db, 'groups', gid, 'events', eid, 'invitations', uid));
  return s.exists() ? (s.data() as Invitation) : null;
}

export async function respond(
  db: Firestore,
  gid: string,
  eid: string,
  uid: string,
  response: 'yes' | 'no' | 'maybe',
  attendees: number,
): Promise<void> {
  await updateDoc(doc(db, 'groups', gid, 'events', eid, 'invitations', uid), {
    response,
    attendees: response === 'no' ? 0 : attendees,
    respondedAt: serverTimestamp(),
  });
}

/** Solo el creador del evento. */
export async function listInvitations(db: Firestore, gid: string, eid: string): Promise<Invitation[]> {
  const snap = await getDocs(collection(db, 'groups', gid, 'events', eid, 'invitations'));
  return snap.docs.map((d) => d.data() as Invitation);
}

export async function cancelEvent(db: Firestore, gid: string, eid: string): Promise<void> {
  await updateDoc(doc(db, 'groups', gid, 'events', eid), { status: 'cancelled' });
}

export async function updateEvent(
  db: Firestore,
  gid: string,
  eid: string,
  p: { place: string; date: Date; message?: string },
): Promise<void> {
  await updateDoc(doc(db, 'groups', gid, 'events', eid), {
    place: p.place.trim(),
    date: Timestamp.fromDate(p.date),
    message: p.message?.trim() ?? '',
  });
}
