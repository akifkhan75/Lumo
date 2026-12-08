import { describe, expect, it } from 'vitest';
import { CONFIDENCE, DISTRESS_PHRASES, PROVISIONAL_SPEECH_THRESHOLDS, SPEECH_SAFEWORD_MODEL, SPEECH_WAKE_MODEL, normalize, speechSignals, validateSafeword } from './speech';
import { decideSignals, type SignalContext } from './signals';

const NOW = 1_800_000_000_000;
const ctx: SignalContext = { sessionActive: false, isNight: false };
const sig = (alts: string[], safeword?: string | null) => speechSignals(alts, { at: NOW, context: ctx, safeword });
const decide = (alts: string[], safeword?: string | null) => decideSignals({
  signals: sig(alts, safeword), thresholds: PROVISIONAL_SPEECH_THRESHOLDS, regionId: 'US', now: NOW,
  enabled: { wake_word: true, distress_phrase: true, safeword: true },
});

describe('normalising what the recogniser returns', () => {
  it('ignores case and punctuation, and collapses spaces', () => {
    expect(normalize('  Hey, LUMO!!  Help — me. ')).toBe('hey lumo help me');
  });
});

describe('the wake word (brand + intent)', () => {
  it('the exact brand with an intent word is strong; it starts the countdown', () => {
    expect(sig(['hey lumo help'])).toMatchObject([{ kind: 'wake_word', confidence: CONFIDENCE.wakeExact, modelId: SPEECH_WAKE_MODEL, onDevice: true }]);
    expect(decide(['Lumo, emergency!']).action).toBe('COUNTDOWN');
  });
  it('a spelling variant is weaker; it only asks', () => {
    for (const v of ['loomo help', 'luma sos', 'lou mo emergency', 'loom o help']) {
      expect(sig([v])[0].confidence).toBe(CONFIDENCE.wakeVariant);
      expect(decide([v]).action).toBe('CONFIRM');
    }
  });
  it('the brand alone, or an intent word alone, does nothing', () => {
    expect(sig(['hey lumo'])).toEqual([]);
    expect(sig(['I need some help with this'])).toEqual([]);
  });
  it('matches whole words: "helpful" or "lumos" are not the trigger', () => {
    expect(sig(['lumo is helpful'])).toEqual([]);
    expect(sig(['lumos help'])).toEqual([]);
    expect(sig(['limo help', 'lumen help'])).toEqual([]);
  });
  it('looks at every alternative and keeps the strongest, as ONE signal', () => {
    const s = sig(['hello there', 'loomo help', 'lumo help']);
    expect(s).toHaveLength(1);
    expect(s[0].confidence).toBe(CONFIDENCE.wakeExact);
  });
});

describe('distress phrases', () => {
  it('ask (never count down) and never claim a brand', () => {
    for (const p of DISTRESS_PHRASES) expect(decide([p]).action).toBe('CONFIRM');
    expect(decide(['somebody please help me now']).action).toBe('CONFIRM');
  });
  it('a lower-ranked alternative is weaker', () => {
    expect(sig(['hello', 'leave me alone'])[0].confidence).toBe(CONFIDENCE.distressLower);
    expect(sig(['leave me alone'])[0].confidence).toBe(CONFIDENCE.distress);
  });
  it('a distress phrase together with the wake word is two independent signals and counts down', () => {
    const d = decide(['lumo help me leave me alone']);
    expect(d.promoted).toBe(true);
    expect(d.action).toBe('COUNTDOWN');
  });
  it('ordinary speech raises nothing', () => {
    expect(sig(['what time is dinner', 'the stop it sign']).filter(s => s.kind !== 'distress_phrase')).toEqual([]);
  });
});

describe('the safeword', () => {
  const WORD = 'purple walrus';
  it('said as the top alternative, escalates at once with no countdown', () => {
    expect(sig(['Purple walrus.'], WORD)).toMatchObject([{ kind: 'safeword', confidence: CONFIDENCE.safewordTop, modelId: SPEECH_SAFEWORD_MODEL }]);
    expect(decide(['purple walrus'], WORD)).toMatchObject({ action: 'ESCALATE_NOW', countdownSeconds: 0 });
  });
  it('found only in a lower alternative, the recogniser was less sure, so it asks', () => {
    const d = decide(['purple wall rest', 'purple walrus'], WORD);
    expect(d.action).toBe('CONFIRM');
  });
  it('is ignored when none is set, when it is not said, and when the stored word no longer passes validation', () => {
    expect(sig(['purple walrus'])).toEqual([]);
    expect(sig(['purple walrus'], null)).toEqual([]);
    expect(sig(['green giraffe'], WORD)).toEqual([]);
    expect(sig(['yes'], 'yes')).toEqual([]);
  });
  it('works inside a longer sentence, on whole words only', () => {
    expect(sig(['okay purple walrus now'], WORD)).toHaveLength(1);
    expect(sig(['purple walruses'], WORD)).toEqual([]);
  });
});

describe('validating a safeword', () => {
  it('accepts a distinctive phrase', () => {
    expect(validateSafeword('Purple Walrus')).toEqual({ ok: true, reason: null });
    expect(validateSafeword('marmalade')).toEqual({ ok: true, reason: null });
  });
  it('refuses empty, too long, too common, overlapping and brand words, each with a reason', () => {
    expect(validateSafeword('  ! ')).toMatchObject({ ok: false, reason: 'Choose a word or short phrase.' });
    expect(validateSafeword('one two three four five six').reason).toMatch(/five words or fewer/);
    for (const w of ['help', 'Yes', 'okay thanks', 'emergency']) expect(validateSafeword(w).ok).toBe(false);
    expect(validateSafeword('help me please').reason).toMatch(/distress phrase/);
    expect(validateSafeword('leave me alone').reason).toMatch(/distress phrase/);
    expect(validateSafeword('hey lumo friend').reason).toMatch(/wake word/);
    expect(validateSafeword('luma land').reason).toMatch(/wake word/);
  });
  it('refuses short single words and very short phrases', () => {
    expect(validateSafeword('tiger').reason).toMatch(/eight letters/);
    expect(validateSafeword('a b c').reason).toMatch(/too short/);
  });
});
