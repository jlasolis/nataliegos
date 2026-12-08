import { doc, getDoc, serverTimestamp, writeBatch, type Firestore } from 'firebase/firestore';
import { canRegister } from './age';
import { generateIdentityKeys, restorePrivateKey, type KeyBackup } from './crypto';

export const ALIAS_MAX = 40;

export type RegistrationErrorCode = 'underage' | 'alias';
export class RegistrationError extends Error {
  constructor(public code: RegistrationErrorCode) {
    super(code);
  }
}

export interface Profile {
  displayName: string;
  countryCode: string;
  publicKey: JsonWebKey;
}

export interface RegistrationInput {
  alias: string;
  declaredAge: number;
  countryCode: string;
}

/**
 * Crea el perfil y la copia cifrada de la clave en una sola escritura atómica.
 * El email no se guarda nunca aquí: vive solo en Authentication.
 * Devuelve el código de recuperación (se muestra una vez) y la clave privada para guardarla
 * en este dispositivo.
 */
export async function registerProfile(db: Firestore, uid: string, input: RegistrationInput) {
  if (!canRegister(input.declaredAge, input.countryCode)) throw new RegistrationError('underage');
  const displayName = input.alias.trim();
  if (displayName.length < 1 || displayName.length > ALIAS_MAX) throw new RegistrationError('alias');

  const keys = await generateIdentityKeys();
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), {
    displayName,
    ageDeclared: true,
    countryCode: input.countryCode.toUpperCase(),
    publicKey: keys.publicKeyJwk,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', uid, 'private', 'keyBackup'), keys.backup);
  await batch.commit();

  return { recoveryCode: keys.recoveryCode, privateKey: keys.privateKey };
}

export async function loadProfile(db: Firestore, uid: string): Promise<Profile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  const d = snap.data();
  return { displayName: d.displayName, countryCode: d.countryCode, publicKey: d.publicKey };
}

/**
 * "Empezar de nuevo" cuando se pierde el código de recuperación: genera un par de claves nuevo,
 * sustituye la clave pública y la copia cifrada, y anota cuándo (keyResetAt). Lo cifrado con las
 * claves antiguas deja de poder abrirse. Devuelve el código nuevo y la clave privada nueva.
 */
export async function resetKeys(db: Firestore, uid: string) {
  const keys = await generateIdentityKeys();
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), { publicKey: keys.publicKeyJwk, keyResetAt: serverTimestamp() });
  batch.set(doc(db, 'users', uid, 'private', 'keyBackup'), keys.backup);
  await batch.commit();
  return { recoveryCode: keys.recoveryCode, privateKey: keys.privateKey };
}

/** Recupera la clave privada en un dispositivo nuevo. Lanza si el código es incorrecto. */
export async function recoverPrivateKey(db: Firestore, uid: string, recoveryCode: string): Promise<CryptoKey> {
  const snap = await getDoc(doc(db, 'users', uid, 'private', 'keyBackup'));
  if (!snap.exists()) throw new Error('no-backup');
  return restorePrivateKey(snap.data() as KeyBackup, recoveryCode);
}
