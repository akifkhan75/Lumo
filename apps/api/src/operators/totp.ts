import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Time-based one-time passwords (RFC 6238), in node:crypto with no dependency — the same stance as the field cipher. Used as the operator second factor (docs/specs/OPERATOR_CONSOLE.md).
 * SHA-1, 6 digits, 30-second step (what Google Authenticator and the like expect). `verify` accepts the step before and after, so a little clock skew does not lock an operator out.
 */
const STEP_SECONDS = 30;
const DIGITS = 6;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** A new base32 secret (160 bits), for a fresh operator. */
export function newTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/=+$/, '').replace(/\s/g, '');
  let bits = '';
  for (const c of clean) {
    const v = B32.indexOf(c);
    if (v < 0) throw new Error('bad base32 in TOTP secret');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function codeForCounter(secret: string, counter: number): string {
  const key = decodeBase32(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return (bin % 10 ** DIGITS).toString().padStart(DIGITS, '0');
}

/** The code for a given moment, for tests and for a client. */
export const totpAt = (secret: string, nowMs: number): string => codeForCounter(secret, Math.floor(nowMs / 1000 / STEP_SECONDS));

/** Does `token` match within ±1 step of now? Constant-time compare per candidate. A non-6-digit token is rejected before any work. */
export function verifyTotp(secret: string, token: string, nowMs: number, window = 1): boolean {
  if (!/^\d{6}$/.test(token)) return false;
  const counter = Math.floor(nowMs / 1000 / STEP_SECONDS);
  const given = Buffer.from(token);
  for (let w = -window; w <= window; w++) {
    const candidate = Buffer.from(codeForCounter(secret, counter + w));
    if (candidate.length === given.length && timingSafeEqual(candidate, given)) return true;
  }
  return false;
}

/** The otpauth:// URI an authenticator app reads (shown once when an operator is created). */
export const otpauthUri = (secret: string, email: string): string =>
  `otpauth://totp/Lumo:${encodeURIComponent(email)}?secret=${secret}&issuer=Lumo&digits=${DIGITS}&period=${STEP_SECONDS}`;
