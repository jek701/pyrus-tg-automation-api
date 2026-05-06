import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';

export function encryptSecret(plainText: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString('base64')).join(':');
}

export function decryptSecret(payload: string): string {
  const key = getEncryptionKey();
  const [ivBase64, tagBase64, encryptedBase64] = payload.split(':');
  if (!ivBase64 || !tagBase64 || !encryptedBase64) throw new Error('Invalid encrypted secret payload');

  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivBase64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagBase64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedBase64, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

function getEncryptionKey(): Buffer {
  if (!env.INTEGRATION_ENCRYPTION_KEY) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY is required to store integration secrets');
  }

  const key = Buffer.from(env.INTEGRATION_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
  }

  return key;
}
