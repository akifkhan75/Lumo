import { SPEED_KEEP_MS, SPEED_LOOKBACK_MS, speedBefore, trimSpeeds, usableSpeed } from '../services/crashSpeed';

describe('crash speed history', () => {
  it('unknown is never zero: only a finite number of 0 or more is a speed (iOS reports -1 for unknown)', () => {
    for (const bad of [-1, Number.NaN, Infinity, null, undefined, '5']) expect(usableSpeed(bad)).toBe(false);
    expect(usableSpeed(0)).toBe(true);
    expect(usableSpeed(13.4)).toBe(true);
  });
  it('uses the highest speed just BEFORE the impact, not the stillness after it', () => {
    const s = [{ t: 1000, mps: 14 }, { t: 5000, mps: 16 }, { t: 9000, mps: 0 }];
    expect(speedBefore(s, 8000)).toBe(16);
    expect(speedBefore(s, 9500)).toBe(16);
  });
  it('ignores speeds after the impact and speeds older than the lookback; none is undefined, not zero', () => {
    expect(speedBefore([{ t: 9000, mps: 30 }], 8000)).toBeUndefined();
    expect(speedBefore([{ t: 0, mps: 30 }], SPEED_LOOKBACK_MS + 1)).toBeUndefined();
    expect(speedBefore([{ t: 0, mps: 30 }], SPEED_LOOKBACK_MS)).toBe(30);
    expect(speedBefore([], 5)).toBeUndefined();
  });
  it('drops samples older than a minute', () => {
    expect(trimSpeeds([{ t: 0, mps: 1 }, { t: SPEED_KEEP_MS, mps: 2 }], SPEED_KEEP_MS + 1)).toEqual([{ t: SPEED_KEEP_MS, mps: 2 }]);
  });
});
