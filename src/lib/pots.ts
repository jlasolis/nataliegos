import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { openEnvelope, sealEnvelope } from './crypto';

export const GIFT_CATEGORIES = [
  'books', 'toys', 'creative', 'clothing', 'accessories', 'tech', 'experiences',
  'sport', 'home', 'beauty', 'food', 'giftcard', 'donation', 'other',
] as const;
export type GiftCategory = (typeof GIFT_CATEGORIES)[number];

export type PotModel = 'free' | 'equal';
export type PotStatus = 'voting' | 'open' | 'closed' | 'cancelled';
export type Leftover = 'upgrade' | 'refund';

export const VOTING_HOURS = 48; // spec: 48 horas para votar
/** Totales visibles solo a partir de 3 aportaciones (spec). */
export const MIN_PUBLIC = 3;

export interface GiftOption {
  id: string;
  title: string;
  category: GiftCategory;
  estimatedCents: number;
  link?: string;
  proposedBy: string;
}

export interface Pot {
  managerUid: string;
  managerPublicKey: JsonWebKey;
  model: PotModel;
  targetCents?: number;
  currency: string;
  deadline: Date;
  leftover: Leftover;
  status: PotStatus;
  votingEndsAt: Date;
  chosenOid?: string;
  publishedCount?: number;
  publishedTotalCents?: number;
}

const base = (gid: string, eid: string) => ['groups', gid, 'events', eid] as const;
const potRef = (db: Firestore, gid: string, eid: string) => doc(db, ...base(gid, eid), 'pot', 'main');

/** Cuota igual: precio dividido entre quienes pueden aportar, redondeado hacia arriba. */
export const equalShare = (targetCents: number, participants: number) =>
  Math.ceil(targetCents / Math.max(1, participants));

/** El total solo se enseña con 3 o más aportaciones. */
export const canShowTotal = (count: number) => count >= MIN_PUBLIC;

// ---------------------------------------------------------------- Opciones
export async function addOption(
  db: Firestore,
  gid: string,
  eid: string,
  uid: string,
  o: { title: string; category: GiftCategory; estimatedCents: number; link?: string },
): Promise<void> {
  const ref = doc(collection(db, ...base(gid, eid), 'options'));
  await writeBatch(db)
    .set(ref, {
      title: o.title.trim(),
      category: o.category,
      estimatedCents: o.estimatedCents,
      ...(o.link?.trim() ? { link: o.link.trim() } : {}),
      proposedBy: uid,
      createdAt: serverTimestamp(),
    })
    .commit();
}

export async function listOptions(db: Firestore, gid: string, eid: string): Promise<GiftOption[]> {
  const snap = await getDocs(collection(db, ...base(gid, eid), 'options'));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GiftOption, 'id'>) }));
}

// ---------------------------------------------------------------- Bote
function toPot(d: Record<string, any>): Pot {
  return {
    ...d,
    deadline: (d.deadline as Timestamp).toDate(),
    votingEndsAt: (d.votingEndsAt as Timestamp).toDate(),
  } as Pot;
}

export async function getPot(db: Firestore, gid: string, eid: string): Promise<Pot | null> {
  const s = await getDoc(potRef(db, gid, eid));
  return s.exists() ? toPot(s.data()) : null;
}

export interface NewPot {
  model: PotModel;
  targetCents?: number;
  currency: string;
  deadline: Date;
  leftover: Leftover;
  /** Por defecto 48 h; las reglas no admiten más. */
  votingHours?: number;
}

/** Quien se ofrece como gestor. Su clave pública queda en el bote para que otros le cifren. */
export async function proposePot(
  db: Firestore,
  gid: string,
  eid: string,
  uid: string,
  managerPublicKey: JsonWebKey,
  p: NewPot,
): Promise<void> {
  await writeBatch(db)
    .set(potRef(db, gid, eid), {
      managerUid: uid,
      managerPublicKey,
      model: p.model,
      ...(p.targetCents ? { targetCents: p.targetCents } : {}),
      currency: p.currency.toUpperCase(),
      deadline: Timestamp.fromDate(p.deadline),
      leftover: p.leftover,
      status: 'voting',
      votingEndsAt: Timestamp.fromMillis(Date.now() + (p.votingHours ?? VOTING_HOURS) * 3_600_000),
      createdAt: serverTimestamp(),
    })
    .commit();
}

// ---------------------------------------------------------------- Votos
export async function hasVoted(db: Firestore, gid: string, eid: string, uid: string): Promise<boolean> {
  return (await getDoc(doc(db, ...base(gid, eid), 'voteReceipts', uid))).exists();
}

/** El voto se guarda sin identificador; el "ya votó" va en otro documento. Un voto por persona. */
export async function vote(db: Firestore, gid: string, eid: string, uid: string, oid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(collection(db, ...base(gid, eid), 'votes')), { oid });
  batch.set(doc(db, ...base(gid, eid), 'voteReceipts', uid), { uid });
  await batch.commit();
}

/** Solo el gestor y solo cuando termina la votación. Orden: más votada primero. */
export async function tallyVotes(db: Firestore, gid: string, eid: string): Promise<{ oid: string; votes: number }[]> {
  const snap = await getDocs(collection(db, ...base(gid, eid), 'votes'));
  const counts = new Map<string, number>();
  for (const d of snap.docs) counts.set(d.data().oid, (counts.get(d.data().oid) ?? 0) + 1);
  return [...counts].map(([oid, votes]) => ({ oid, votes })).sort((a, b) => b.votes - a.votes);
}

export async function openPot(db: Firestore, gid: string, eid: string, chosenOid: string): Promise<void> {
  await updateDoc(potRef(db, gid, eid), { status: 'open', chosenOid });
}

// ---------------------------------------------------------------- Aportaciones
export async function hasPledged(db: Firestore, gid: string, eid: string, uid: string): Promise<boolean> {
  return (await getDoc(doc(db, ...base(gid, eid), 'pledgeReceipts', uid))).exists();
}

/** Cifra (alias, importe) con la clave del gestor en este dispositivo. Un compromiso por persona. */
export async function pledge(
  db: Firestore,
  gid: string,
  eid: string,
  uid: string,
  managerPublicKey: JsonWebKey,
  alias: string,
  cents: number,
): Promise<void> {
  const sealed = await sealEnvelope(managerPublicKey, { alias, cents });
  const batch = writeBatch(db);
  batch.set(doc(collection(db, ...base(gid, eid), 'pledges')), { sealed, status: 'pending' });
  batch.set(doc(db, ...base(gid, eid), 'pledgeReceipts', uid), { uid });
  await batch.commit();
}

export interface OpenedPledge {
  id: string;
  alias: string;
  cents: number;
  status: 'pending' | 'received';
}

/** Solo el gestor, con su clave privada. Los sobres que no abre (clave antigua) se cuentan aparte. */
export async function listPledges(
  db: Firestore,
  gid: string,
  eid: string,
  privateKey: CryptoKey,
): Promise<{ pledges: OpenedPledge[]; unreadable: number }> {
  const snap = await getDocs(collection(db, ...base(gid, eid), 'pledges'));
  const pledges: OpenedPledge[] = [];
  let unreadable = 0;
  for (const d of snap.docs) {
    try {
      const p = await openEnvelope<{ alias: string; cents: number }>(privateKey, d.data().sealed);
      pledges.push({ id: d.id, alias: p.alias, cents: p.cents, status: d.data().status });
    } catch {
      unreadable++;
    }
  }
  return { pledges, unreadable };
}

export async function markReceived(db: Firestore, gid: string, eid: string, pledgeId: string): Promise<void> {
  await updateDoc(doc(db, ...base(gid, eid), 'pledges', pledgeId), { status: 'received' });
}

/** Publica recuento y, solo con 3 o más recibidas, el total. */
export async function publishTotals(db: Firestore, gid: string, eid: string, received: OpenedPledge[]) {
  const count = received.length;
  await updateDoc(potRef(db, gid, eid), {
    publishedCount: count,
    ...(canShowTotal(count) ? { publishedTotalCents: received.reduce((s, p) => s + p.cents, 0) } : {}),
  });
}

/** Borra sobres, votos y comprobantes. Se llama tras cerrar o cancelar. */
export async function purge(db: Firestore, gid: string, eid: string): Promise<void> {
  for (const name of ['pledges', 'pledgeReceipts', 'votes', 'voteReceipts']) {
    const snap = await getDocs(collection(db, ...base(gid, eid), name));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
}

/** Cierra el bote: publica el total de lo recibido (si procede) y purga. */
export async function closePot(db: Firestore, gid: string, eid: string, received: OpenedPledge[]): Promise<void> {
  const count = received.length;
  await updateDoc(potRef(db, gid, eid), {
    status: 'closed',
    closedAt: serverTimestamp(),
    publishedCount: count,
    ...(canShowTotal(count) ? { publishedTotalCents: received.reduce((s, p) => s + p.cents, 0) } : {}),
  });
  await purge(db, gid, eid);
}

export async function cancelPot(db: Firestore, gid: string, eid: string): Promise<void> {
  await updateDoc(potRef(db, gid, eid), { status: 'cancelled' });
  await purge(db, gid, eid);
}

/** Retira un bote cancelado para poder proponer otro. */
export async function removeCancelledPot(db: Firestore, gid: string, eid: string): Promise<void> {
  await deleteDoc(potRef(db, gid, eid));
}
