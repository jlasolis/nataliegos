// Claves de cifrado de aportaciones (spec, módulo Identidad).
// - Par ECDH P-256 generado en el dispositivo. La clave pública se publica; la privada solo sale
//   cifrada con una clave derivada de un código de recuperación que únicamente conoce el usuario.
// - El servidor nunca ve la clave privada ni el código en claro.
// - Passkey PRF queda fuera de esta primera versión (decisión pendiente).

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const PBKDF2_ITERATIONS = 600_000; // OWASP 2023 para PBKDF2-HMAC-SHA256
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export interface KeyBackup {
  version: 1;
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64 (PKCS8 cifrado con AES-GCM)
}

export interface GeneratedIdentityKeys {
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
  recoveryCode: string;
  backup: KeyBackup;
}

const b64 = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** 160 bits aleatorios en base32 Crockford, agrupados de 4 en 4 (32 caracteres + guiones). */
export function generateRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

async function deriveBackupKey(code: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(normalizeRecoveryCode(code)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function createBackup(privateKey: CryptoKey, recoveryCode: string): Promise<KeyBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(recoveryCode, salt, PBKDF2_ITERATIONS);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', privateKey);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, pkcs8);
  return { version: 1, iterations: PBKDF2_ITERATIONS, salt: b64(salt), iv: b64(iv), ciphertext: b64(ciphertext) };
}

/** Lanza si el código es incorrecto o el respaldo está alterado (AES-GCM autentica). */
export async function restorePrivateKey(backup: KeyBackup, recoveryCode: string): Promise<CryptoKey> {
  const key = await deriveBackupKey(recoveryCode, unb64(backup.salt), backup.iterations);
  const pkcs8 = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(backup.iv) }, key, unb64(backup.ciphertext));
  return crypto.subtle.importKey('pkcs8', pkcs8, ECDH, true, ['deriveBits']);
}

/**
 * ¿La clave privada guardada en este dispositivo corresponde a la clave pública publicada en el
 * perfil? Si no, las claves se renovaron desde otro dispositivo ("empezar de nuevo") y esta copia
 * ya no sirve para abrir lo que se cifre a partir de ahora.
 */
export async function keyMatchesPublic(privateKey: CryptoKey, publicKeyJwk: JsonWebKey): Promise<boolean> {
  const jwk = await crypto.subtle.exportKey('jwk', privateKey);
  return jwk.x === publicKeyJwk.x && jwk.y === publicKeyJwk.y;
}

export async function generateIdentityKeys(): Promise<GeneratedIdentityKeys> {
  const pair = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const recoveryCode = generateRecoveryCode();
  const backup = await createBackup(pair.privateKey, recoveryCode);
  return { publicKeyJwk, privateKey: pair.privateKey, recoveryCode, backup };
}

// ---- Sobres cifrados para el gestor del bote (spec, "Cifrado de aportaciones") ----------------
// Cifrado híbrido: clave efímera ECDH + clave pública del gestor → AES-GCM. El servidor solo ve el
// texto cifrado; solo la clave privada del gestor lo abre.

async function envelopeKey(privateKey: CryptoKey, publicKey: CryptoKey): Promise<CryptoKey> {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  const digest = await crypto.subtle.digest('SHA-256', bits);
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealEnvelope(managerPublicKey: JsonWebKey, payload: unknown): Promise<string> {
  const pub = await crypto.subtle.importKey('jwk', managerPublicKey, ECDH, false, []);
  const eph = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const key = await envelopeKey(eph.privateKey, pub);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  const epk = await crypto.subtle.exportKey('jwk', eph.publicKey);
  return btoa(JSON.stringify({ v: 1, epk, iv: b64(iv), ct: b64(ct) }));
}

/** Lanza si el sobre no es para esta clave o fue alterado. */
export async function openEnvelope<T>(privateKey: CryptoKey, sealed: string): Promise<T> {
  const { epk, iv, ct } = JSON.parse(atob(sealed));
  const pub = await crypto.subtle.importKey('jwk', epk, ECDH, false, []);
  const key = await envelopeKey(privateKey, pub);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}
