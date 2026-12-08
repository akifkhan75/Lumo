import { describe, expect, it } from 'vitest';
import { detectionRecord, explainDetection, plainDetection } from './detection';
import { decideSignals, type SafetySignal } from './signals';
import { PROVISIONAL_SPEECH_THRESHOLDS } from './speech';
import { PROVISIONAL_MOTION_THRESHOLDS } from './motion';

const NOW = 1_800_000_000_000;
const sig = (kind: SafetySignal['kind'], confidence: number, modelId: string, o: Partial<SafetySignal> = {}): SafetySignal =>
  ({ kind, label: 'x', confidence, modelId, at: NOW, onDevice: true, context: { sessionActive: false, isNight: false }, ...o });
const decide = (signals: SafetySignal[], more = {}) => decideSignals({
  signals, thresholds: { ...PROVISIONAL_MOTION_THRESHOLDS, ...PROVISIONAL_SPEECH_THRESHOLDS }, regionId: 'US', now: NOW,
  enabled: { fall: true, impact: true, wake_word: true, distress_phrase: true, safeword: true }, ...more,
});

describe('detection record', () => {
  it('carries the signal, model and version, confidence (2 dp), bands and the thresholds in force', () => {
    const r = detectionRecord(decide([sig('fall', 0.8123, 'motion-rules-fall-v0', { label: 'free_fall_then_impact' })]), true);
    expect(r).toEqual({
      v: 1, action: 'COUNTDOWN', askedFirst: true, promoted: false,
      signals: [{ kind: 'fall', label: 'free_fall_then_impact', modelId: 'motion-rules-fall-v0', confidence: 0.81, band: 'high', usedBand: 'high', medium: 0.5, high: 0.8 }],
    });
  });
  it('lists only signals the engine COUNTED: an unmeasured or disabled one decided nothing', () => {
    const r = detectionRecord(decide([sig('fall', 0.9, 'motion-rules-fall-v0'), sig('wake_word', 0.99, 'no-such-model')]), false);
    expect(r.signals.map(s => s.kind)).toEqual(['fall']);
    expect(detectionRecord(decide([sig('fall', 0.9, 'unknown')]), false).signals).toEqual([]);
  });
  it('records a lowered band and a promotion', () => {
    const lowered = detectionRecord(decide([sig('fall', 0.9, 'motion-rules-fall-v0')], { cancellationsLastDay: { fall: 3 } }), true);
    expect(lowered.signals[0]).toMatchObject({ band: 'high', usedBand: 'medium' });
    const promoted = detectionRecord(decide([sig('fall', 0.6, 'motion-rules-fall-v0'), sig('wake_word', 0.6, 'asr-text-match-wake-v0')]), false);
    expect(promoted.promoted).toBe(true);
  });
  it('contains no free text beyond the engine\'s own short labels, and nothing from audio, speech or sensors', () => {
    const r = detectionRecord(decide([sig('safeword', 0.9, 'asr-text-match-safeword-v0', { label: 'safeword' })]), false);
    expect(Object.keys(r).sort()).toEqual(['action', 'askedFirst', 'promoted', 'signals', 'v']);
    expect(Object.keys(r.signals[0]).sort()).toEqual(['band', 'confidence', 'high', 'kind', 'label', 'medium', 'modelId', 'usedBand']);
  });
});

describe('explaining it', () => {
  it('says what, which model and version, how sure, and whether the person was asked', () => {
    const r = detectionRecord(decide([sig('fall', 0.8, 'motion-rules-fall-v0')]), true);
    expect(explainDetection(r)).toBe('A fall was detected (motion-rules-fall-v0, confidence 0.80, high; thresholds 0.50 and 0.80). You were asked first.');
  });
  it('says two signals agreed, and handles a record with no counted signal', () => {
    const r = detectionRecord(decide([sig('fall', 0.6, 'motion-rules-fall-v0'), sig('distress_phrase', 0.6, 'asr-text-match-distress-v0')]), false);
    expect(explainDetection(r)).toMatch(/A fall was detected.*; A distress phrase was detected.* Two independent signals agreed\./);
    expect(explainDetection({ v: 1, action: 'IGNORE', askedFirst: false, promoted: false, signals: [] })).toBe('An automatic trigger fired.');
  });
  it('names every kind', () => {
    for (const k of ['wake_word', 'distress_phrase', 'safeword', 'audio_event', 'impact', 'fall'] as const) {
      expect(explainDetection({ v: 1, action: 'CONFIRM', askedFirst: false, promoted: false, signals: [{ kind: k, label: 'x', modelId: 'm-v0', confidence: 0.5, band: 'medium', usedBand: 'medium', medium: 0.5, high: 0.8 }] })).toMatch(/was detected/);
    }
  });
});

describe('plain words for the person', () => {
  it('says what started it, that it may be a mistake, and whether they were asked: no model id, no number', () => {
    const r = detectionRecord(decide([sig('fall', 0.8, 'motion-rules-fall-v0')]), true);
    expect(plainDetection(r)).toBe('Started automatically because a fall was detected. This may be a mistake. You were asked first.');
    expect(plainDetection(r)).not.toMatch(/motion-rules|0\.\d|threshold/);
    expect(plainDetection(detectionRecord(decide([sig('fall', 0.8, 'motion-rules-fall-v0')]), false))).not.toMatch(/asked first/);
  });
  it('joins several and handles none', () => {
    const r = detectionRecord(decide([sig('fall', 0.6, 'motion-rules-fall-v0'), sig('distress_phrase', 0.6, 'asr-text-match-distress-v0')]), false);
    expect(plainDetection(r)).toContain('a fall was detected and a call for help was heard');
    expect(plainDetection({ v: 1, action: 'IGNORE', askedFirst: false, promoted: false, signals: [] })).toContain('something that looked like an emergency');
  });
  it('has words for every kind', () => {
    for (const k of ['wake_word', 'distress_phrase', 'safeword', 'audio_event', 'impact', 'fall'] as const) {
      expect(plainDetection({ v: 1, action: 'CONFIRM', askedFirst: false, promoted: false, signals: [{ kind: k, label: 'x', modelId: 'm-v0', confidence: 0.5, band: 'medium', usedBand: 'medium', medium: 0.5, high: 0.8 }] })).toMatch(/Started automatically because/);
    }
  });
});
