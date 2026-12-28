import crypto from 'node:crypto';
import { loadLocalEnv } from './env.js';

const ALGORITHM = 'aes-256-gcm';
const KEY_HEX_RE = /^[0-9a-f]{64}$/i;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

function getEncryptionKeyBuffer() {
  loadLocalEnv();
  const raw = String(process.env.BOT_ENCRYPTION_KEY || '').trim();
  if (!KEY_HEX_RE.test(raw)) {
    throw new Error(
      '[cryptoVault] BOT_ENCRYPTION_KEY no está configurada o no tiene exactamente 64 caracteres hexadecimales (32 bytes).'
    );
  }
  return Buffer.from(raw, 'hex');
}

/**
 * Cifra un secreto (ej. llave API personal) con AES-256-GCM e IV aleatorio de 12 bytes.
 * Devuelve { encrypted, iv, authTag } codificados en hexadecimal.
 */
export function encryptSecret(plainText) {
  const clean = String(plainText || '');
  if (!clean) {
    throw new Error('[cryptoVault] No se puede cifrar un texto vacío.');
  }

  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const encryptedBuf = Buffer.concat([
    cipher.update(clean, 'utf8'),
    cipher.final(),
  ]);
  const authTagBuf = cipher.getAuthTag();

  return {
    encrypted: encryptedBuf.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTagBuf.toString('hex'),
  };
}

/**
 * Descifra un secreto cifrado con AES-256-GCM validando el authTag de integridad.
 */
export function decryptSecret({ encrypted, iv, authTag }) {
  const encHex = String(encrypted || '').trim();
  const ivHex = String(iv || '').trim();
  const tagHex = String(authTag || '').trim();

  if (
    !encHex ||
    !/^[0-9a-f]+$/i.test(encHex) ||
    !/^[0-9a-f]+$/i.test(ivHex) ||
    !/^[0-9a-f]+$/i.test(tagHex)
  ) {
    throw new Error('[cryptoVault] Formato de secreto cifrado inválido.');
  }

  const ivBuf = Buffer.from(ivHex, 'hex');
  const tagBuf = Buffer.from(tagHex, 'hex');
  if (ivBuf.length !== IV_BYTES || tagBuf.length !== AUTH_TAG_BYTES) {
    throw new Error('[cryptoVault] Longitud de IV o authTag inválida.');
  }

  const key = getEncryptionKeyBuffer();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, ivBuf);
  decipher.setAuthTag(tagBuf);

  const decryptedBuf = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);

  return decryptedBuf.toString('utf8');
}
