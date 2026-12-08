import { describe, expect, it } from 'vitest';
import { bucketOf, evaluateFlags } from './evaluate';
import { FLAG_KEYS, FLAG_REGISTRY } from './registry';

describe('the registry', () => {
  it('never names the manual SOS path, the emergency screen, the dialler, the ladder or the ledger: they cannot be switched off', () => {
    for (const k of FLAG_KEYS) expect(k).not.toMatch(/manual|sos|emergency|dial|escalat|ledger|alert|countdown/i);
  });
});

describe('evaluating flags', () => {
  it('with no row, a flag is its default', () => {
    const out = evaluateFlags([], 'install-1234');
    for (const k of FLAG_KEYS) expect(out[k]).toBe(FLAG_REGISTRY[k].defaultOn);
  });
  it('off is off for everyone, whatever the percentage', () => {
    for (let i = 0; i < 50; i++) expect(evaluateFlags([{ key: 'shake_trigger', enabled: false, rolloutPercent: 100 }], `install-${i}`).shake_trigger).toBe(false);
  });
  it('0% is off and 100% is on, for every install including one with no id', () => {
    expect(evaluateFlags([{ key: 'voice_trigger', enabled: true, rolloutPercent: 0 }], 'install-1').voice_trigger).toBe(false);
    expect(evaluateFlags([{ key: 'voice_trigger', enabled: true, rolloutPercent: 100 }], undefined).voice_trigger).toBe(true);
  });
  it('a staged rollout is stable per install and roughly the share asked for', () => {
    const rows = [{ key: 'crash_trigger', enabled: true, rolloutPercent: 25 }];
    const on = Array.from({ length: 2000 }, (_, i) => evaluateFlags(rows, `install-${i}`).crash_trigger);
    expect(on).toEqual(Array.from({ length: 2000 }, (_, i) => evaluateFlags(rows, `install-${i}`).crash_trigger)); // the same twice
    const share = on.filter(Boolean).length / 2000;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.3);
  });
  it('widening a rollout never switches anyone off who already had it', () => {
    for (let i = 0; i < 500; i++) {
      const narrow = evaluateFlags([{ key: 'shake_trigger', enabled: true, rolloutPercent: 10 }], `install-${i}`).shake_trigger;
      const wide = evaluateFlags([{ key: 'shake_trigger', enabled: true, rolloutPercent: 50 }], `install-${i}`).shake_trigger;
      if (narrow) expect(wide).toBe(true);
    }
  });
  it('an unknown install is the last to get a partial rollout', () => {
    expect(bucketOf(undefined, 'shake_trigger')).toBe(99);
    expect(evaluateFlags([{ key: 'shake_trigger', enabled: true, rolloutPercent: 99 }], undefined).shake_trigger).toBe(false);
  });
  it('ignores a row for a key that is not registered, and clamps a silly percentage', () => {
    expect(Object.keys(evaluateFlags([{ key: 'manual_sos', enabled: false, rolloutPercent: 0 }], 'i'))).not.toContain('manual_sos');
    expect(evaluateFlags([{ key: 'voice_trigger', enabled: true, rolloutPercent: 500 }], 'install-9').voice_trigger).toBe(true);
    expect(evaluateFlags([{ key: 'voice_trigger', enabled: true, rolloutPercent: -5 }], 'install-9').voice_trigger).toBe(false);
  });
});
