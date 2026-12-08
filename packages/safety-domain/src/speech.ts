import type { SafetySignal, SignalContext, ThresholdTable } from './signals';

/**
 * Speech triggers by TEXT MATCH (DET-5 interim, DET-6, docs/specs/SPEECH_TRIGGERS.md). Pure: no clock, no I/O, no recogniser.
 * It reads what the phone's own speech recogniser TRANSCRIBED (a list of alternatives, best first) and returns SIGNALS for the decision engine. It decides nothing about help.
 *
 * WHAT THIS IS NOT: a wake-word model. It is string matching over a transcript the recogniser produced, so it inherits the recogniser's accuracy, accents and language, none of which is measured.
 * `@react-native-voice/voice` gives no per-alternative confidence, so the confidence here is a JUDGEMENT about how strict the match was and how highly the recogniser ranked it (KI-154).
 * English only (ADR-0015): another language is simply never matched, so the feature is off for it, which is the safe direction.
 */
export const SPEECH_WAKE_MODEL = 'asr-text-match-wake-v0';
export const SPEECH_DISTRESS_MODEL = 'asr-text-match-distress-v0';
export const SPEECH_SAFEWORD_MODEL = 'asr-text-match-safeword-v0';

/** PROVISIONAL. Named so, because nobody has measured these. Without an entry the engine ignores the model as UNMEASURED. */
export const PROVISIONAL_SPEECH_THRESHOLDS: ThresholdTable = {
  [SPEECH_WAKE_MODEL]: { medium: 0.5, high: 0.8 },
  [SPEECH_DISTRESS_MODEL]: { medium: 0.5, high: 0.8 },
  [SPEECH_SAFEWORD_MODEL]: { medium: 0.5, high: 0.8 },
};

/** "Lumo" is a coined word, so recognisers transcribe it inconsistently. The exact spelling is stronger evidence than a variant. High-collision homophones ("limo", "lumen") are excluded on purpose. */
const BRAND_EXACT = ['lumo'];
const BRAND_VARIANTS = ['loomo', 'luma', 'lou mo', 'loom o'];
const INTENT_WORDS = ['emergency', 'help', 'sos'];

/** Said TO someone, with no brand: ask, never count down (a TV or a quarrel says these too). */
export const DISTRESS_PHRASES = ['help me', 'leave me alone', 'get away from me', 'let go of me', 'stop it', 'somebody help', 'call the police', 'call 911', 'call nine one one'];

export const CONFIDENCE = {
  wakeExact: 0.85,
  wakeVariant: 0.65,
  distress: 0.6,
  distressLower: 0.55,
  safewordTop: 0.9,
  safewordLower: 0.75,
} as const;

/** Lower case, letters and digits only, single spaces: what a recogniser's punctuation and capitals must not be able to break. */
export const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const hasPhrase = (text: string, phrase: string): boolean => ` ${text} `.includes(` ${phrase} `);

/** Words so common that a safeword made of them would fire in ordinary speech or collide with another trigger. */
const TOO_COMMON = new Set(['help', 'emergency', 'sos', 'yes', 'no', 'ok', 'okay', 'stop', 'hello', 'hi', 'hey', 'please', 'police', 'lumo', 'cancel', 'sorry', 'thanks', 'thank you', 'water', 'home', 'mom', 'dad']);

export interface SafewordCheck {
  readonly ok: boolean;
  /** Why not, in a sentence the person can act on. */
  readonly reason: string | null;
}

/** A safeword must be hard to say by accident. Two or more words, or one long unusual one; never an existing trigger or distress phrase. */
export function validateSafeword(raw: string): SafewordCheck {
  const s = normalize(raw);
  const words = s.split(' ').filter(Boolean);
  if (words.length === 0) return { ok: false, reason: 'Choose a word or short phrase.' };
  if (words.length > 5) return { ok: false, reason: 'Keep it to five words or fewer so it is easy to say under stress.' };
  if (TOO_COMMON.has(s) || words.every(w => TOO_COMMON.has(w))) return { ok: false, reason: 'That is too common: you would say it by accident, or it already triggers something else.' };
  if (DISTRESS_PHRASES.some(p => hasPhrase(s, p) || hasPhrase(p, s))) return { ok: false, reason: 'That overlaps a distress phrase Lumo already listens for.' };
  if (BRAND_EXACT.concat(BRAND_VARIANTS).some(b => hasPhrase(s, b))) return { ok: false, reason: 'Do not use the wake word as your safeword.' };
  if (words.length === 1 && s.length < 8) return { ok: false, reason: 'A single word needs at least eight letters, or use two words.' };
  if (s.replace(/ /g, '').length < 6) return { ok: false, reason: 'That is too short to be recognised reliably.' };
  return { ok: true, reason: null };
}

export interface SpeechOptions {
  /** The person's own safeword, or null/undefined if they have not set one. It lives on the phone only. */
  readonly safeword?: string | null;
  /** Epoch ms on the device clock, when the transcript arrived. */
  readonly at: number;
  readonly context: SignalContext;
}

/**
 * Signals from one recogniser result. `alternatives` are best first. At most ONE signal per kind (the strongest), so a recogniser that repeats a phrase in three alternatives is still one witness.
 * A safeword that fails validation is ignored here too (a stored word that no longer passes cannot fire).
 */
export function speechSignals(alternatives: readonly string[], opts: SpeechOptions): SafetySignal[] {
  const texts = alternatives.map(normalize);
  const make = (kind: SafetySignal['kind'], label: string, confidence: number, modelId: string): SafetySignal =>
    ({ kind, label, confidence, modelId, at: opts.at, onDevice: true, context: opts.context });
  const out: SafetySignal[] = [];

  let wake = 0;
  texts.forEach(t => {
    const intent = INTENT_WORDS.some(w => hasPhrase(t, w));
    if (!intent) return;
    if (BRAND_EXACT.some(b => hasPhrase(t, b))) wake = Math.max(wake, CONFIDENCE.wakeExact);
    else if (BRAND_VARIANTS.some(b => hasPhrase(t, b))) wake = Math.max(wake, CONFIDENCE.wakeVariant);
  });
  if (wake > 0) out.push(make('wake_word', 'brand_with_intent', wake, SPEECH_WAKE_MODEL));

  let distress = 0;
  texts.forEach((t, i) => { if (DISTRESS_PHRASES.some(p => hasPhrase(t, p))) distress = Math.max(distress, i === 0 ? CONFIDENCE.distress : CONFIDENCE.distressLower); });
  if (distress > 0) out.push(make('distress_phrase', 'distress_phrase', distress, SPEECH_DISTRESS_MODEL));

  const sw = opts.safeword ? normalize(opts.safeword) : '';
  if (sw && validateSafeword(sw).ok) {
    let best = 0;
    texts.forEach((t, i) => { if (hasPhrase(t, sw)) best = Math.max(best, i === 0 ? CONFIDENCE.safewordTop : CONFIDENCE.safewordLower); });
    if (best > 0) out.push(make('safeword', 'safeword', best, SPEECH_SAFEWORD_MODEL));
  }
  return out;
}
