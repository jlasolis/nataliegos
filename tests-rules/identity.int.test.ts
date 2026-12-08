import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, type Firestore } from 'firebase/firestore';
import { loadProfile, recoverPrivateKey, registerProfile, RegistrationError, resetKeys } from '../src/lib/identity';
import { generateRecoveryCode } from '../src/lib/crypto';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nataliegos-identity-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

// rules-unit-testing tipa el resultado como Firestore de la API compat; en ejecución es el modular.
const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;

describe('flujo de identidad contra reglas reales', () => {
  it('registra perfil y copia cifrada de la clave, sin email', async () => {
    const db = as('u1');
    const { recoveryCode } = await registerProfile(db, 'u1', { alias: '  Marta ', declaredAge: 14, countryCode: 'es' });
    expect(recoveryCode).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);

    const profile = await loadProfile(db, 'u1');
    expect(profile?.displayName).toBe('Marta');
    expect(profile?.countryCode).toBe('ES');

    const raw = (await getDoc(doc(db, 'users', 'u1'))).data()!;
    expect(Object.keys(raw).sort()).toEqual(['ageDeclared', 'countryCode', 'createdAt', 'displayName', 'publicKey']);
    expect(JSON.stringify(raw)).not.toContain('@');
    expect(raw.publicKey.d).toBeUndefined(); // nunca la parte privada
  });

  it('un menor de la edad mínima no completa el registro y no se escribe nada', async () => {
    const db = as('u1');
    await expect(registerProfile(db, 'u1', { alias: 'Pablo', declaredAge: 13, countryCode: 'ES' })).rejects.toBeInstanceOf(
      RegistrationError,
    );
    expect(await loadProfile(db, 'u1')).toBeNull();
  });

  it('rechaza un alias vacío o demasiado largo', async () => {
    const db = as('u1');
    await expect(registerProfile(db, 'u1', { alias: '   ', declaredAge: 20, countryCode: 'ES' })).rejects.toThrow();
    await expect(registerProfile(db, 'u1', { alias: 'x'.repeat(41), declaredAge: 20, countryCode: 'ES' })).rejects.toThrow();
  });

  it('recupera la clave privada en otro dispositivo con el código, y no con otro', async () => {
    const { recoveryCode, privateKey } = await registerProfile(as('u1'), 'u1', {
      alias: 'Marta',
      declaredAge: 30,
      countryCode: 'ES',
    });
    const otherDevice = as('u1');
    const restored = await recoverPrivateKey(otherDevice, 'u1', recoveryCode);
    const a = await crypto.subtle.exportKey('pkcs8', privateKey);
    const b = await crypto.subtle.exportKey('pkcs8', restored);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);

    await expect(recoverPrivateKey(otherDevice, 'u1', generateRecoveryCode())).rejects.toThrow();
  });

  it('sin código de recuperación: empezar de nuevo crea claves nuevas e invalida las antiguas', async () => {
    const db = as('u1');
    const first = await registerProfile(db, 'u1', { alias: 'Marta', declaredAge: 30, countryCode: 'ES' });
    const before = (await getDoc(doc(db, 'users', 'u1'))).data()!;

    const second = await resetKeys(db, 'u1');
    const after = (await getDoc(doc(db, 'users', 'u1'))).data()!;

    expect(second.recoveryCode).not.toBe(first.recoveryCode);
    expect(after.publicKey.x).not.toBe(before.publicKey.x); // clave pública nueva
    expect(after.keyResetAt).toBeDefined(); // queda constancia
    expect(after.displayName).toBe('Marta'); // el perfil no se toca
    expect(after.ageDeclared).toBe(true);

    // El código antiguo ya no abre nada; el nuevo restaura la clave nueva.
    await expect(recoverPrivateKey(db, 'u1', first.recoveryCode)).rejects.toThrow();
    const restored = await recoverPrivateKey(db, 'u1', second.recoveryCode);
    const a = await crypto.subtle.exportKey('pkcs8', second.privateKey);
    const b = await crypto.subtle.exportKey('pkcs8', restored);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('otro usuario no puede renovar las claves de alguien', async () => {
    await registerProfile(as('u1'), 'u1', { alias: 'Marta', declaredAge: 30, countryCode: 'ES' });
    await expect(resetKeys(as('u2'), 'u1')).rejects.toThrow();
  });

  it('otro usuario no puede leer el perfil ni la copia de la clave', async () => {
    await registerProfile(as('u1'), 'u1', { alias: 'Marta', declaredAge: 30, countryCode: 'ES' });
    await expect(getDoc(doc(as('u2'), 'users', 'u1'))).rejects.toThrow();
    await expect(getDoc(doc(as('u2'), 'users', 'u1', 'private', 'keyBackup'))).rejects.toThrow();
    await expect(getDocs(collection(as('u2'), 'users'))).rejects.toThrow(); // no hay listado de usuarios
  });
});
