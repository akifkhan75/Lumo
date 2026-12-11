import { describe, expect, it } from 'vitest';
import { newTotpSecret, otpauthUri, totpAt, verifyTotp } from './totp';

describe('TOTP', () => {
  const secret = newTotpSecret();
  const T = 1_700_000_000_000;
  it('a fresh secret is base32 and long enough', () => expect(secret).toMatch(/^[A-Z2-7]{32}$/));
  it('the code it makes now verifies now', () => expect(verifyTotp(secret, totpAt(secret, T), T)).toBe(true));
  it('accepts the step before and after, but not two steps away', () => {
    expect(verifyTotp(secret, totpAt(secret, T - 30_000), T)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, T + 30_000), T)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, T + 90_000), T)).toBe(false);
  });
  it('rejects the wrong code, a non-6-digit token, and a different secret', () => {
    expect(verifyTotp(secret, '000000', T)).toBe(totpAt(secret, T) === '000000');
    expect(verifyTotp(secret, '12345', T)).toBe(false);
    expect(verifyTotp(secret, 'abcdef', T)).toBe(false);
    expect(verifyTotp(newTotpSecret(), totpAt(secret, T), T)).toBe(false);
  });
  it('matches a known RFC 6238-style vector (SHA-1, 6 digits)', () => {
    // secret "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" (ASCII "1234567890..." base32) at t=59 → 94287082 → last 6 = 287082
    expect(totpAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe('287082');
  });
  it('the otpauth uri names the issuer and the operator', () => {
    const u = otpauthUri(secret, 'op@example.com');
    expect(u).toContain('issuer=Lumo');
    expect(u).toContain('op%40example.com');
    expect(u).toContain(`secret=${secret}`);
  });
});
