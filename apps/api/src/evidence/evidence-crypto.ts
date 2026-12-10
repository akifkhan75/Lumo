import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Evidence encryption: a random 256-bit DATA KEY per item encrypts that item's chunks (AES-256-GCM); the data key is stored WRAPPED by EVIDENCE_KEK, a key that is separate from DATA_ENCRYPTION_KEY
 * (keys are managed apart from data, PRO-4). Each chunk's authenticated data binds it to its item and position, so a stored chunk cannot be swapped into another item or slot without failing authentication.
 */
const aad = (itemId: string, seq: number) => Buffer.from(`evidence:${itemId}:${seq}`);

export const sha256Hex = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

export function parseKek(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  const k = Buffer.from(raw, 'base64');
  return k.length === 32 ? k : null;
}

export function newDataKey(): Buffer {
  return randomBytes(32);
}

export function wrapKey(kek: Buffer, itemId: string, dataKey: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', kek, iv);
  c.setAAD(Buffer.from(`evidence-key:${itemId}`));
  const ct = Buffer.concat([c.update(dataKey), c.final()]);
  return [iv, c.getAuthTag(), ct].map((p) => p.toString('base64url')).join('.');
}

export function unwrapKey(kek: Buffer, itemId: string, wrapped: string): Buffer {
  const [iv, tag, ct] = wrapped.split('.').map((p) => Buffer.from(p, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', kek, iv);
  d.setAAD(Buffer.from(`evidence-key:${itemId}`));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

export function encryptChunk(dataKey: Buffer, itemId: string, seq: number, plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', dataKey, iv);
  c.setAAD(aad(itemId, seq));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function decryptChunk(dataKey: Buffer, itemId: string, seq: number, stored: Buffer): Buffer {
  const iv = stored.subarray(0, 12);
  const tag = stored.subarray(12, 28);
  const d = createDecipheriv('aes-256-gcm', dataKey, iv);
  d.setAAD(aad(itemId, seq));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(stored.subarray(28)), d.final()]);
}
