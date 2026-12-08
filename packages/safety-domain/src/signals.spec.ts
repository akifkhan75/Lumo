import { describe, expect, it } from 'vitest';
import {
  CANCELLATIONS_TO_LOWER, COUNTDOWN_SECONDS, CRASH_PLAUSIBLE_SPEED_MPS, SIGNAL_KINDS, WINDOW_MS,
  bandOf, decideSignals, explainSignalDecision, impactPlausible, thresholdsFor,
  type Action, type SafetySignal, type SignalContext, type SignalDecisionInput, type SignalKind, type ThresholdTable,
} from './signals';

const NOW = 1_800_000_000_000;
const T = { medium: 0.5, high: 0.8 };
const TABLE: ThresholdTable = { 'asr-v1': T, 'cls-v1': T, 'seq-v1': T, 'seq-v1@PK': { medium: 0.6, high: 0.9 } };
const ALL_ON = { wake_word: true, distress_phrase: true, safeword: true, audio_event: true, impact: true, fall: true } as const;
const ctx = (o: Partial<SignalContext> = {}): SignalContext => ({ sessionActive: false, isNight: false, ...o });
const MODEL: Record<SignalKind, string> = { wake_word: 'asr-v1', distress_phrase: 'asr-v1', safeword: 'asr-v1', audio_event: 'cls-v1', impact: 'seq-v1', fall: 'seq-v1' };
const sig = (kind: SignalKind, confidence: number, o: Partial<SafetySignal> = {}): SafetySignal =>
  ({ kind, label: 'x', confidence, modelId: MODEL[kind], at: NOW - 1000, onDevice: true, context: ctx(), ...o });
const run = (signals: SafetySignal[], o: Partial<SignalDecisionInput> = {}) => decideSignals({ signals, thresholds: TABLE, regionId: 'US', enabled: ALL_ON, now: NOW, ...o });
const LOW = 0.2, MED = 0.6, HIGH = 0.9;
const FAST = ctx({ speedMps: CRASH_PLAUSIBLE_SPEED_MPS });

describe('thresholds are data', () => {
  it('a region\'s own thresholds win over the general ones, and the general ones are the fallback', () => {
    expect(thresholdsFor(TABLE, 'seq-v1', 'PK')).toEqual({ medium: 0.6, high: 0.9 });
    expect(thresholdsFor(TABLE, 'seq-v1', 'US')).toEqual(T);
  });
  it('an unknown model, or malformed thresholds, are NO thresholds (never a default)', () => {
    expect(thresholdsFor(TABLE, 'nope', 'US')).toBeNull();
    expect(thresholdsFor({ bad: { medium: 0.9, high: 0.5 } }, 'bad', 'US')).toBeNull(); // medium above high
    expect(thresholdsFor({ bad: { medium: 0, high: 0.5 } }, 'bad', 'US')).toBeNull();
    expect(thresholdsFor({ bad: { medium: 0.5, high: 1.5 } }, 'bad', 'US')).toBeNull();
    expect(thresholdsFor({ 'm@US': { medium: 2, high: 1 }, m: T }, 'm', 'US')).toEqual(T); // a broken regional entry falls back
  });
  it('turns a confidence into a band at the edges', () => {
    expect(bandOf(0.4999, T)).toBe('low'); expect(bandOf(0.5, T)).toBe('medium');
    expect(bandOf(0.7999, T)).toBe('medium'); expect(bandOf(0.8, T)).toBe('high');
  });
  it('changing the table changes the decision for the SAME signal, with no code change', () => {
    const s = [sig('fall', 0.85)];
    expect(run(s).action).toBe('COUNTDOWN');
    expect(run(s, { thresholds: { 'seq-v1': { medium: 0.5, high: 0.95 } } }).action).toBe('CONFIRM');
  });
});

describe('what is ignored, and why it says so', () => {
  it('a model with no thresholds is UNMEASURED and does nothing: the feature is off, not shipped hopefully', () => {
    const d = run([sig('safeword', 0.99, { modelId: 'unmeasured-model' })]);
    expect(d.action).toBe('IGNORE');
    expect(d.reasons).toContain('safeword:UNMEASURED');
    expect(d.countdownSeconds).toBeNull();
  });
  it('a confidence outside 0 to 1, or not a number, never escalates', () => {
    for (const c of [Number.NaN, -0.1, 1.2, Number.POSITIVE_INFINITY]) expect(run([sig('safeword', c)])).toMatchObject({ action: 'IGNORE', reasons: ['safeword:INVALID'] });
  });
  it('a signal that was not made on the device is refused', () => {
    expect(run([{ ...sig('safeword', 0.99), onDevice: false as unknown as true }])).toMatchObject({ action: 'IGNORE', reasons: ['safeword:NOT_ON_DEVICE'] });
  });
  it('a trigger the person has not enabled is ignored', () => {
    expect(run([sig('fall', 0.99)], { enabled: { ...ALL_ON, fall: false } })).toMatchObject({ action: 'IGNORE', reasons: ['fall:DISABLED'] });
    expect(run([sig('fall', 0.99)], { enabled: {} }).action).toBe('IGNORE'); // absent is off
  });
  it('a stale signal, or one from the future, is ignored', () => {
    expect(run([sig('fall', 0.99, { at: NOW - WINDOW_MS - 1 })])).toMatchObject({ action: 'IGNORE', reasons: ['fall:STALE'] });
    expect(run([sig('fall', 0.99, { at: NOW + WINDOW_MS + 1 })]).reasons).toContain('fall:STALE');
    expect(run([sig('fall', 0.99, { at: NOW - WINDOW_MS })]).action).toBe('COUNTDOWN'); // the edge is inside
  });
  it('no signals at all is IGNORE with nothing to explain', () => {
    const d = run([]);
    expect(d).toMatchObject({ action: 'IGNORE', countdownSeconds: null, promoted: false, sensitivityLowered: [] });
    expect(explainSignalDecision(d)).toBe('IGNORE: no usable signal');
  });
});

describe('the table of AI_SAFETY_SPEC section 2, one signal at a time', () => {
  const at = (kind: SignalKind, c: number, context: SignalContext = ctx()) => run([sig(kind, c, { context })]).action;
  it('safeword: high escalates AT ONCE with no countdown; medium asks; low is logged', () => {
    const d = run([sig('safeword', HIGH)]);
    expect(d).toMatchObject({ action: 'ESCALATE_NOW', countdownSeconds: 0 });
    expect(at('safeword', MED)).toBe('CONFIRM');
    expect(at('safeword', LOW)).toBe('LOG');
  });
  it('wake word, distress phrase and fall: high is a countdown, medium asks, low is logged', () => {
    for (const k of ['wake_word', 'distress_phrase', 'fall'] as const) {
      expect(at(k, HIGH)).toBe('COUNTDOWN'); expect(at(k, MED)).toBe('CONFIRM'); expect(at(k, LOW)).toBe('LOG');
    }
    expect(run([sig('wake_word', HIGH)]).countdownSeconds).toBe(COUNTDOWN_SECONDS);
  });
  it('an audio event NEVER escalates: high only asks discreetly, medium only raises sensitivity, low is logged', () => {
    expect(at('audio_event', HIGH)).toBe('CONFIRM');
    expect(at('audio_event', MED)).toBe('RAISE_SENSITIVITY');
    expect(at('audio_event', LOW)).toBe('LOG');
    expect(run([sig('audio_event', 1)]).countdownSeconds).toBeNull();
  });
  it('an impact: high with a plausible speed is a countdown (advisory); high with none or a slow one only asks; anything less is logged', () => {
    expect(at('impact', HIGH, FAST)).toBe('COUNTDOWN');
    expect(at('impact', HIGH, ctx())).toBe('CONFIRM'); // no speed known
    expect(at('impact', HIGH, ctx({ speedMps: CRASH_PLAUSIBLE_SPEED_MPS - 0.1 }))).toBe('CONFIRM');
    expect(at('impact', MED, FAST)).toBe('CONFIRM'); // plausible at vehicle speed: asks
    expect(at('impact', MED, ctx())).toBe('LOG'); // no speed: only logged
    expect(at('impact', LOW, FAST)).toBe('LOG');
    expect(impactPlausible(ctx())).toBe(false);
  });
});

describe('context never changes how sure a signal is', () => {
  it('night, and a running session, change nothing about the band or the action', () => {
    const base = run([sig('audio_event', MED)]);
    for (const context of [ctx({ isNight: true }), ctx({ sessionActive: true }), ctx({ isNight: true, sessionActive: true })]) {
      const d = run([sig('audio_event', MED, { context })]);
      expect(d.action).toBe(base.action);
      expect(d.basis[0].band).toBe(base.basis[0].band);
    }
  });
});

describe('two independent signals promote one band', () => {
  it('different kinds promote: a medium fall and a medium wake word each become high, and the countdown starts', () => {
    const d = run([sig('fall', MED), sig('wake_word', MED)]);
    expect(d).toMatchObject({ action: 'COUNTDOWN', promoted: true });
    expect(d.reasons).toContain('PROMOTED_BY_INDEPENDENT_SIGNALS');
    expect(d.basis.map(b => b.usedBand)).toEqual(['high', 'high']);
  });
  it('the same kind twice is one witness and promotes nothing', () => {
    const d = run([sig('fall', MED), sig('fall', MED, { at: NOW - 2000 })]);
    expect(d).toMatchObject({ action: 'CONFIRM', promoted: false });
  });
  it('a signal that is ignored does not count as a second witness', () => {
    expect(run([sig('fall', MED), sig('wake_word', 0.99, { modelId: 'unmeasured' })]).promoted).toBe(false);
  });
  it('promotion lifts only the signals that counted: an ignored one in the same window stays as it was', () => {
    const d = run([sig('fall', MED), sig('wake_word', MED), sig('distress_phrase', 0.99, { modelId: 'unmeasured' })]);
    expect(d.promoted).toBe(true);
    expect(d.basis.map(b => b.status)).toEqual(['COUNTED', 'COUNTED', 'UNMEASURED']);
    expect(d.basis[2].usedBand).toBeNull();
  });
  it('AUDIO ALONE NEVER ESCALATES, however it is combined with other audio, or promoted', () => {
    const bands = [LOW, MED, HIGH, 1];
    const ceiling = SEVERITY_OF('CONFIRM');
    for (const a of bands) for (const b of bands) {
      const d = run([sig('audio_event', a), sig('audio_event', b, { label: 'y', at: NOW - 2000 })]);
      expect(SEVERITY_OF(d.action)).toBeLessThanOrEqual(ceiling);
    }
  });
  it('an audio event plus another signal can lift the OTHER signal, which is then judged on its own rules (so audio alone still cannot, by itself, start a countdown)', () => {
    expect(run([sig('audio_event', HIGH), sig('wake_word', LOW)]).action).toBe('CONFIRM'); // low wake word promoted to medium: asks
    expect(run([sig('audio_event', HIGH), sig('wake_word', MED)]).action).toBe('COUNTDOWN'); // the wake word was medium and is promoted
  });
  it('a safeword promoted from medium escalates at once (two independent witnesses to a deliberate act)', () => {
    expect(run([sig('safeword', MED), sig('fall', MED)]).action).toBe('ESCALATE_NOW');
  });
  it('the most severe action across the signals wins', () => {
    expect(run([sig('audio_event', HIGH), sig('safeword', HIGH)]).action).toBe('ESCALATE_NOW');
  });
});

describe('a person\'s own cancellations lower a trigger\'s sensitivity', () => {
  it('after enough, a high-confidence trigger drops one band, so it asks instead of counting down, and the decision says so', () => {
    const d = run([sig('fall', HIGH)], { cancellationsLastDay: { fall: CANCELLATIONS_TO_LOWER } });
    expect(d).toMatchObject({ action: 'CONFIRM', sensitivityLowered: ['fall'] });
    expect(d.basis[0]).toMatchObject({ band: 'high', usedBand: 'medium' });
    expect(d.reasons).toContain('SENSITIVITY_LOWERED:fall');
  });
  it('one cancellation, or none, changes nothing', () => {
    expect(run([sig('fall', HIGH)], { cancellationsLastDay: { fall: CANCELLATIONS_TO_LOWER - 1 } }).action).toBe('COUNTDOWN');
    expect(run([sig('fall', HIGH)], { cancellationsLastDay: {} }).action).toBe('COUNTDOWN');
    expect(run([sig('fall', HIGH)], { cancellationsLastDay: { wake_word: 9 } }).action).toBe('COUNTDOWN'); // another trigger's
  });
  it('it never lowers below low, and does not claim to have lowered what was already lowest', () => {
    const d = run([sig('fall', LOW)], { cancellationsLastDay: { fall: 9 } });
    expect(d.basis[0].usedBand).toBe('low');
    expect(d.sensitivityLowered).toEqual([]);
  });
  it('a SAFEWORD is never lowered: it is a deliberate act', () => {
    const d = run([sig('safeword', HIGH)], { cancellationsLastDay: { safeword: 50 } });
    expect(d).toMatchObject({ action: 'ESCALATE_NOW', sensitivityLowered: [] });
  });
  it('lowering happens before promotion, so two witnesses can still lift a lowered trigger', () => {
    expect(run([sig('fall', MED), sig('wake_word', MED)], { cancellationsLastDay: { fall: 5 } }).basis.map(b => b.usedBand)).toEqual(['medium', 'high']);
  });
});

describe('every decision can be reconstructed', () => {
  it('carries each signal, its model and version, confidence, the thresholds used, and both bands', () => {
    const d = run([sig('impact', 0.85, { label: 'crash', modelId: 'seq-v1', context: FAST })], { regionId: 'PK' });
    expect(d.basis[0]).toMatchObject({ kind: 'impact', label: 'crash', modelId: 'seq-v1', confidence: 0.85, status: 'COUNTED', thresholds: { medium: 0.6, high: 0.9 }, band: 'medium', usedBand: 'medium' });
    expect(d.action).toBe('CONFIRM'); // a medium impact at vehicle speed asks
  });
  it('explains an escalation in one line with no position, audio or text in it', () => {
    const d = run([sig('fall', 0.85, { label: 'free_fall' })]);
    expect(explainSignalDecision(d)).toBe('COUNTDOWN in 10s: fall/free_fall seq-v1 0.85 high');
    const lowered = run([sig('fall', 0.85, { label: 'free_fall' })], { cancellationsLastDay: { fall: 3 } });
    expect(explainSignalDecision(lowered)).toBe('CONFIRM: fall/free_fall seq-v1 0.85 high->medium');
    expect(explainSignalDecision(run([sig('safeword', 0.9)]))).toBe('ESCALATE_NOW in 0s: safeword/x asr-v1 0.90 high');
  });
  it('is deterministic: the same input gives the same decision', () => {
    const input = { signals: [sig('fall', MED), sig('wake_word', MED)] };
    expect(run(input.signals)).toEqual(run(input.signals));
  });
  it('knows every kind the spec names', () => {
    expect([...SIGNAL_KINDS].sort()).toEqual(['audio_event', 'distress_phrase', 'fall', 'impact', 'safeword', 'wake_word']);
  });
});

function SEVERITY_OF(a: Action): number { return ['IGNORE', 'LOG', 'RAISE_SENSITIVITY', 'CONFIRM', 'COUNTDOWN', 'ESCALATE_NOW'].indexOf(a); }
