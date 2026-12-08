import { describe, it, expect } from 'vitest';
import {
  createBackup,
  generateIdentityKeys,
  generateRecoveryCode,
  keyMatchesPublic,
  normalizeRecoveryCode,
  restorePrivateKey,
} from '../src/lib/crypto';

describe('claves de identidad', () => {
  it('el código de recuperación tiene 32 caracteres en grupos de 4 y no se repite', () => {
    const a = generateRecoveryCode();
    expect(a).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(generateRecoveryCode()).not.toBe(a);
  });

  it('la clave pública es solo pública y el respaldo no contiene la privada en claro', async () => {
    const k = await generateIdentityKeys();
    expect(k.publicKeyJwk.d).toBeUndefined();
    const text = JSON.stringify(k.backup);
    expect(text).not.toContain(k.recoveryCode);
    const raw = new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey));
    const asB64 = Buffer.from(raw).toString('base64');
    expect(text).not.toContain(asB64.slice(0, 40));
  });

  it('recupera la clave privada en un dispositivo nuevo con el código correcto', async () => {
    const k = await generateIdentityKeys();
    // Escribe el código en minúsculas y sin guiones, como lo teclearía una persona.
    const typed = k.recoveryCode.toLowerCase().replace(/-/g, ' ');
    const restored = await restorePrivateKey(k.backup, typed);

    // Prueba funcional: ambos derivan el mismo secreto con la misma clave pública ajena.
    const other = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const a = await crypto.subtle.deriveBits({ name: 'ECDH', public: other.publicKey }, k.privateKey, 256);
    const b = await crypto.subtle.deriveBits({ name: 'ECDH', public: other.publicKey }, restored, 256);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('un código incorrecto no permite recuperar la clave', async () => {
    const k = await generateIdentityKeys();
    await expect(restorePrivateKey(k.backup, generateRecoveryCode())).rejects.toThrow();
  });

  it('un respaldo alterado se rechaza', async () => {
    const k = await generateIdentityKeys();
    const tampered = { ...k.backup, ciphertext: Buffer.from('x'.repeat(64)).toString('base64') };
    await expect(restorePrivateKey(tampered, k.recoveryCode)).rejects.toThrow();
  });

  it('cada respaldo usa sal y vector distintos', async () => {
    const k = await generateIdentityKeys();
    const again = await createBackup(k.privateKey, k.recoveryCode);
    expect(again.salt).not.toBe(k.backup.salt);
    expect(again.iv).not.toBe(k.backup.iv);
  });

  it('detecta si la clave guardada en un dispositivo ya no es la publicada (claves renovadas en otro)', async () => {
    const a = await generateIdentityKeys();
    const b = await generateIdentityKeys();
    expect(await keyMatchesPublic(a.privateKey, a.publicKeyJwk)).toBe(true);
    expect(await keyMatchesPublic(a.privateKey, b.publicKeyJwk)).toBe(false);
    // y tras restaurar desde el respaldo sigue coincidiendo: dos dispositivos, misma clave
    const restored = await restorePrivateKey(a.backup, a.recoveryCode);
    expect(await keyMatchesPublic(restored, a.publicKeyJwk)).toBe(true);
  });

  it('normaliza confusiones habituales al teclear (O/0, I/L/1)', () => {
    expect(normalizeRecoveryCode('abco-il1z')).toBe('ABC0111Z');
  });
});

describe('sobres cifrados para el gestor', () => {
  it('solo la clave del gestor abre el sobre y el texto cifrado no contiene el importe ni el alias', async () => {
    const { sealEnvelope, openEnvelope } = await import('../src/lib/crypto');
    const manager = await generateIdentityKeys();
    const other = await generateIdentityKeys();
    const sealed = await sealEnvelope(manager.publicKeyJwk, { alias: 'Ana', cents: 1234 });
    expect(atob(sealed)).not.toContain('Ana');
    expect(await openEnvelope(manager.privateKey, sealed)).toEqual({ alias: 'Ana', cents: 1234 });
    await expect(openEnvelope(other.privateKey, sealed)).rejects.toThrow();
    // Dos sobres iguales producen textos distintos (clave efímera e IV nuevos).
    expect(await sealEnvelope(manager.publicKeyJwk, { alias: 'Ana', cents: 1234 })).not.toBe(sealed);
  });
});
