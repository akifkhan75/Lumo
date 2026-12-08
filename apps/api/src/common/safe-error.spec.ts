import { describe, expect, it } from 'vitest';
import { safeDetail, safeError, safeFrames } from './safe-error';

const SECRET = '+923001234577 / 33.684412,73.047912 / zzpenicillinzz';

describe('what is safe to log about an error', () => {
  it('names the kind and never the message', () => {
    const e = new Error(`Invalid invocation: { phone: "${SECRET}" }`);
    expect(safeError(e)).toBe('Error');
    expect(safeDetail(e)).not.toContain('+9230');
    expect(safeDetail(e)).not.toContain('33.6844');
    expect(safeDetail(e)).not.toContain('zzpenicillinzz');
  });
  it('keeps where it happened: the frames, with no message line', () => {
    const f = safeFrames(new Error(SECRET));
    expect(f).toMatch(/^\s+at /m);
    expect(f).not.toContain(SECRET);
  });
  it('adds a short database or HTTP code, the model, and FIELD NAMES, never values', () => {
    const e = Object.assign(new SyntaxError(`Unexpected token in "${SECRET}"`), { code: 'P2002', meta: { modelName: 'User', target: ['email', 'phone'], value: SECRET } });
    expect(safeError(e)).toBe('SyntaxError code=P2002 model=User fields=email,phone');
    expect(safeError(Object.assign(new Error('x'), { status: 429 }))).toBe('Error code=429');
  });
  it('refuses a "code" that is really free text, so a message cannot be smuggled in through it', () => {
    expect(safeError(Object.assign(new Error('x'), { code: SECRET }))).toBe('Error');
    expect(safeError(Object.assign(new Error('x'), { meta: { target: SECRET } }))).toBe('Error');
  });
  it('something that is not an Error is logged as its type, not its value', () => {
    expect(safeError(SECRET)).toBe('string');
    expect(safeError({ phone: SECRET })).toBe('object');
    expect(safeFrames(SECRET)).toBe('');
  });
});
