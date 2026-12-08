import { createHash, randomBytes } from 'node:crypto';

/**
 * Refresh tokens (KI-4, docs/specs/SESSIONS.md). Opaque and random, so the only thing stored is a hash; 256 bits, so a plain SHA-256 is enough (there is nothing to guess).
 */
export const ACCESS_TOKEN_TTL = '1h';
/** Sliding: every use issues a new token good for this long. A phone unused for 90 days is signed out. */
export const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** Absolute: a login never outlives this, however often it is used. */
export const FAMILY_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
/**
 * A token that was just used and is presented again within this is a RETRY, not theft: the phone sent the refresh, the answer was lost, and it asked again. The new
 * token was never delivered, so it gets another one in the same family. Past it, presenting a used token revokes the whole family.
 */
export const REUSE_GRACE_MS = 30 * 1000;
/** Used tokens are kept this long so that reuse can still be recognised, then deleted. */
export const USED_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export const newRefreshToken = (): string => randomBytes(32).toString('base64url');
export const hashRefreshToken = (token: string): string => createHash('sha256').update(token).digest('hex');
