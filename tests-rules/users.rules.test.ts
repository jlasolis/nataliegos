import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';

let env: RulesTestEnvironment;

const validUser = () => ({
  displayName: 'Marta',
  ageDeclared: true,
  countryCode: 'ES',
  publicKey: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
  createdAt: serverTimestamp(),
});
const validBackup = () => ({ version: 1, iterations: 600000, salt: 's', iv: 'i', ciphertext: 'c' });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nataliegos-rules-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid: string) => env.authenticatedContext(uid).firestore();
const seed = (uid: string) =>
  env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', uid), { ...validUser(), createdAt: new Date() });
    await setDoc(doc(db, 'users', uid, 'private', 'keyBackup'), validBackup());
  });

describe('reglas de usuarios', () => {
  it('un usuario crea su propio perfil válido', async () => {
    await assertSucceeds(setDoc(doc(as('u1'), 'users', 'u1'), validUser()));
  });

  it('no se puede crear el perfil de otro usuario ni sin sesión', async () => {
    await assertFails(setDoc(doc(as('u2'), 'users', 'u1'), validUser()));
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'users', 'u1'), validUser()));
  });

  it('no se puede registrar sin declarar la edad mínima', async () => {
    await assertFails(setDoc(doc(as('u1'), 'users', 'u1'), { ...validUser(), ageDeclared: false }));
  });

  it('el perfil no admite email ni campos no previstos', async () => {
    await assertFails(setDoc(doc(as('u1'), 'users', 'u1'), { ...validUser(), email: 'a@b.es' }));
  });

  it('el perfil de un usuario no lo lee nadie más', async () => {
    await seed('u1');
    await assertSucceeds(getDoc(doc(as('u1'), 'users', 'u1')));
    await assertFails(getDoc(doc(as('u2'), 'users', 'u1')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users', 'u1')));
  });

  it('solo se puede cambiar el nombre visible', async () => {
    await seed('u1');
    await assertSucceeds(updateDoc(doc(as('u1'), 'users', 'u1'), { displayName: 'Marta G.' }));
    await assertFails(updateDoc(doc(as('u1'), 'users', 'u1'), { ageDeclared: false }));
    await assertFails(updateDoc(doc(as('u1'), 'users', 'u1'), { countryCode: 'PT' }));
    await assertFails(updateDoc(doc(as('u1'), 'users', 'u1'), { publicKey: { kty: 'EC' } }));
  });

  it('renovar las claves exige marca de fecha y solo toca clave pública y esa marca', async () => {
    await seed('u1');
    const ref = () => doc(as('u1'), 'users', 'u1');
    const pk = (n: string) => ({ kty: 'EC', crv: 'P-256', x: n, y: n });
    // Intentos inválidos primero (cada uno con una clave distinta de la guardada).
    await assertFails(updateDoc(ref(), { publicKey: pk('a') })); // sin marca de fecha
    await assertFails(updateDoc(ref(), { publicKey: pk('b'), keyResetAt: new Date(0) })); // fecha falsa
    await assertFails(updateDoc(ref(), { publicKey: pk('c'), keyResetAt: serverTimestamp(), ageDeclared: false }));
    await assertFails(updateDoc(ref(), { publicKey: 'no-es-un-mapa', keyResetAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('u2'), 'users', 'u1'), { publicKey: pk('d'), keyResetAt: serverTimestamp() }));
    // El válido, al final.
    await assertSucceeds(updateDoc(ref(), { publicKey: pk('nuevo'), keyResetAt: serverTimestamp() }));
  });

  it('el borrado directo del perfil está prohibido', async () => {
    await seed('u1');
    await assertFails(deleteDoc(doc(as('u1'), 'users', 'u1')));
  });

  it('la copia cifrada de la clave solo la ve su propietario', async () => {
    await seed('u1');
    await assertSucceeds(getDoc(doc(as('u1'), 'users', 'u1', 'private', 'keyBackup')));
    await assertFails(getDoc(doc(as('u2'), 'users', 'u1', 'private', 'keyBackup')));
  });

  it('la copia de la clave no admite campos en claro', async () => {
    await assertSucceeds(setDoc(doc(as('u1'), 'users', 'u1', 'private', 'keyBackup'), validBackup()));
    await assertFails(
      setDoc(doc(as('u1'), 'users', 'u1', 'private', 'keyBackup'), { ...validBackup(), privateKey: 'raw' }),
    );
  });

  it('cualquier otra colección está cerrada', async () => {
    await assertFails(setDoc(doc(as('u1'), 'cualquiera', 'x'), { a: 1 }));
  });
});
