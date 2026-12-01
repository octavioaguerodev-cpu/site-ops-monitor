// Hosting credentials at rest. AES-256-GCM with a key derived from PANEL_SECRET_KEY (or the panel
// password as a fallback). The key never leaves the panel process and a changed key fails closed.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'enc:v1:';
let cached = null;

function key() {
  if (cached) return cached;
  const secret = process.env.PANEL_SECRET_KEY || process.env.PANEL_SESSION_SECRET || process.env.PANEL_PASSWORD;
  if (!secret) throw new Error('PANEL_SECRET_KEY (o PANEL_PASSWORD) es obligatoria para cifrar credenciales');
  cached = createHash('sha256').update(`site-ops-panel-secrets:${secret}`).digest();
  return cached;
}

export const isEncrypted = (value) => String(value ?? '').startsWith(PREFIX);

/** Encrypts a secret. Empty values pass through; already-encrypted values are not re-wrapped. */
export function encryptSecret(plain) {
  if (plain == null || plain === '') return plain;
  if (isEncrypted(plain)) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `${PREFIX}${Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url')}`;
}

/** Decrypts a value. Legacy plaintext passes through so it can be migrated on the next write. */
export function decryptSecret(value) {
  if (value == null || value === '') return value;
  if (!isEncrypted(value)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), 'base64url');
  if (raw.length < 12 + 16 + 1) throw new Error('secreto cifrado inválido');
  const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}
