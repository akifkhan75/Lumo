import { describe, expect, it } from 'vitest';
import { PROVISIONAL_MOTION_THRESHOLDS, decideSignals, detectionRecord, type SafetySignal } from '@lumo/safety-domain';
import { MAX_DETECTION_SIGNALS, parseDetection } from './detection';

const NOW = 1_800_000_000_000;
const good = () => ({ v: 1, action: 'CONFIRM', askedFirst: true, promoted: false, signals: [{ kind: 'fall', label: 'free_fall_then_impact', modelId: 'motion-rules-fall-v0', confidence: 0.62, band: 'medium', usedBand: 'medium', medium: 0.5, high: 0.8 }] });

describe('parseDetection (untrusted input from the device)', () => {
  it('accepts exactly what the device-side engine produces (parity with @lumo/safety-domain)', () => {
    const s: SafetySignal = { kind: 'fall', label: 'free_fall_then_impact', confidence: 0.62, modelId: 'motion-rules-fall-v0', at: NOW, onDevice: true, context: { sessionActive: false, isNight: false } };
    const d = decideSignals({ signals: [s], thresholds: PROVISIONAL_MOTION_THRESHOLDS, regionId: 'any', enabled: { fall: true }, now: NOW });
    const rec = detectionRecord(d, true);
    expect(parseDetection(JSON.parse(JSON.stringify(rec)))).toEqual(rec);
  });
  it('rebuilds from a whitelist: an extra field, in the record or a signal, is dropped, never stored', () => {
    const raw = { ...good(), transcript: 'help me', lat: 1, signals: [{ ...good().signals[0], audio: 'xxxx', position: [1, 2] }] };
    const out = parseDetection(raw)!;
    expect(Object.keys(out).sort()).toEqual(['action', 'askedFirst', 'promoted', 'signals', 'v']);
    expect(Object.keys(out.signals[0]).sort()).toEqual(['band', 'confidence', 'high', 'kind', 'label', 'medium', 'modelId', 'usedBand']);
    expect(JSON.stringify(out)).not.toMatch(/help me|audio|position|lat/);
  });
  it('drops (returns null for) anything malformed, so it can never fail an SOS', () => {
    const bad: unknown[] = [null, undefined, 'x', 5, [], {}, { ...good(), v: 2 }, { ...good(), action: 'NUKE' }, { ...good(), askedFirst: 'yes' }, { ...good(), promoted: 1 }, { ...good(), signals: 'x' },
      { ...good(), signals: Array(MAX_DETECTION_SIGNALS + 1).fill(good().signals[0]) }];
    for (const b of bad) expect(parseDetection(b)).toBeNull();
  });
  it('drops a signal with a bad kind, band, number, or a label or model id that is not a plain id', () => {
    const s = good().signals[0];
    const variants = [{ kind: 'telepathy' }, { band: 'huge' }, { usedBand: 1 }, { confidence: 1.5 }, { confidence: -0.1 }, { confidence: Number.NaN }, { medium: 0.9, high: 0.5 }, { high: 2 },
      { label: 'Has Spaces' }, { label: 'x'.repeat(65) }, { label: '' }, { modelId: 'Capital' }, { modelId: 'a/b' }, { modelId: 'my name is Sam' }, { modelId: 5 }];
    for (const v of variants) expect(parseDetection({ ...good(), signals: [{ ...s, ...v }] })).toBeNull();
    expect(parseDetection({ ...good(), signals: [s, { ...s, kind: 'bad' }] })).toBeNull();
  });
  it('accepts an empty signal list and every action and band', () => {
    expect(parseDetection({ ...good(), signals: [] })).toMatchObject({ signals: [] });
    for (const a of ['IGNORE', 'LOG', 'RAISE_SENSITIVITY', 'CONFIRM', 'COUNTDOWN', 'ESCALATE_NOW']) expect(parseDetection({ ...good(), action: a })).not.toBeNull();
  });
});
