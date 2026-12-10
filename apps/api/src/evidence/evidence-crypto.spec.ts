import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { decryptChunk, encryptChunk, newDataKey, parseKek, unwrapKey, wrapKey } from './evidence-crypto';
import { readEvidenceStoreConfig } from './evidence-store';

describe('evidence crypto', () => {
  const key = newDataKey();
  it('round-trips a chunk', () => {
    const p = randomBytes(1000);
    expect(decryptChunk(key, 'i', 3, encryptChunk(key, 'i', 3, p)).equals(p)).toBe(true);
  });
  it('a chunk cannot be moved to another item or position', () => {
    const c = encryptChunk(key, 'item-a', 0, randomBytes(50));
    expect(() => decryptChunk(key, 'item-b', 0, c)).toThrow();
    expect(() => decryptChunk(key, 'item-a', 1, c)).toThrow();
  });
  it('a flipped byte fails authentication', () => {
    const c = encryptChunk(key, 'i', 0, randomBytes(50));
    c[c.length - 1] ^= 1;
    expect(() => decryptChunk(key, 'i', 0, c)).toThrow();
  });
  it('a data key unwraps only under the same KEK and item', () => {
    const kek = randomBytes(32);
    const w = wrapKey(kek, 'i', key);
    expect(unwrapKey(kek, 'i', w).equals(key)).toBe(true);
    expect(() => unwrapKey(randomBytes(32), 'i', w)).toThrow();
    expect(() => unwrapKey(kek, 'other', w)).toThrow();
  });
  it('a KEK must be exactly 32 bytes; storage is null unless fully configured', () => {
    expect(parseKek(undefined)).toBeNull();
    expect(parseKek(Buffer.alloc(16).toString('base64'))).toBeNull();
    expect(parseKek(Buffer.alloc(32).toString('base64'))).not.toBeNull();
    expect(readEvidenceStoreConfig({})).toBeNull();
    expect(readEvidenceStoreConfig({ EVIDENCE_S3_BUCKET: 'b', EVIDENCE_S3_ACCESS_KEY_ID: 'a' })).toBeNull();
  });
});
