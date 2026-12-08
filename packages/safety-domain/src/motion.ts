import type { SafetySignal, SignalContext, ThresholdTable } from './signals';

/**
 * The crash and fall sequence detector (DET-4, docs/specs/MOTION_DETECTION.md). Pure: no clock, no I/O, no model, no sensor. It reads a WINDOW of accelerometer samples and says what
 * pattern is in it, as a CANDIDATE that the decision engine (signals.ts) then judges. It decides nothing about help.
 *
 * It replaces "one reading above 6 G", which fired on a dropped phone and a roller coaster (EDGE_CASES A1, A2). What a single peak cannot tell apart, a SEQUENCE can in part:
 *   free fall before the impact, how sharp and how hard the impact is, whether it is one impact or a repeating pattern, and whether the phone is STILL afterwards.
 *
 * WHAT IT CANNOT DO, and the code is built around it: a phone alone cannot reliably tell a person's fall from a phone being dropped. So a FALL candidate is capped below the
 * "high" band and can only ever ASK the person ("are you OK?"), never start a countdown. A crash (IMPACT) can reach a countdown, but the engine requires a plausible speed for that.
 *
 * EVERY NUMBER HERE IS A PROVISIONAL JUDGEMENT, NOT A MEASUREMENT (KI-151). They need labelled traces from real devices before any claim. Samples are in g, as the platform reports them.
 */
export interface MotionSample {
  /** Epoch ms or any monotonic ms: only differences are used. */
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Context window around a peak: the evaluator is given [peak - PRE_MS, peak + POST_MS]. */
export const PRE_MS = 1500;
export const POST_MS = 3000;
/** Below this the readings are not detailed enough to see a free fall (a 10 Hz stream cannot): the detector abstains rather than guess. */
export const MAX_MEDIAN_INTERVAL_MS = 60;
export const MIN_SAMPLES = 40;

export const IMPACT_FLOOR_G = 2.5;
export const FALL_MIN_PEAK_G = 2.5;
export const IMPACT_MIN_PEAK_G = 4;
export const FREE_FALL_G = 0.5;
export const FREE_FALL_MIN_MS = 120;
/** Free fall must end this close to the impact to belong to it. */
export const FREE_FALL_TO_IMPACT_MS = 300;
export const STILL_BAND_G = 0.12;
/** Stillness is judged from this long after the impact, so the bounce and the settling are not counted. */
export const SETTLE_MS = 500;
export const MIN_STILL_SAMPLES = 20;
/** Three separate impacts, or half a second above 2 g, is a ride, a sport, a shake: not a crash or a fall. */
export const REPEATED_IMPACTS = 3;
export const SUSTAINED_G = 2;
export const SUSTAINED_MS = 500;
/** A fall candidate never reaches the "high" band: without data to separate it from a dropped phone it may only ask. */
export const FALL_CONFIDENCE_CEILING = 0.75;
export const IMPACT_CONFIDENCE_CEILING = 0.9;

export const MOTION_FALL_MODEL = 'motion-rules-fall-v0';
export const MOTION_IMPACT_MODEL = 'motion-rules-impact-v0';
/** Thresholds for these two models until measurement replaces them. Named PROVISIONAL because that is what they are. */
export const PROVISIONAL_MOTION_THRESHOLDS: ThresholdTable = {
  [MOTION_FALL_MODEL]: { medium: 0.5, high: 0.8 },
  [MOTION_IMPACT_MODEL]: { medium: 0.5, high: 0.8 },
};

export type MotionReason = 'TOO_FEW_SAMPLES' | 'SAMPLING_TOO_COARSE' | 'NO_IMPACT' | 'REPEATED_PATTERN' | 'NOT_A_CANDIDATE' | 'CANDIDATE';

export interface MotionFeatures {
  readonly peakG: number;
  /** Longest run of near-zero readings ending just before the impact, ms. 0 if none. */
  readonly freeFallMs: number;
  /** Share (0 to 1) of the settled readings after the impact that are still; 0 if there were too few to say. */
  readonly stillness: number;
  readonly impacts: number;
}

export interface MotionCandidate {
  readonly kind: 'impact' | 'fall';
  readonly label: string;
  readonly confidence: number;
  readonly modelId: string;
  /** When the impact began, in the samples' own clock. */
  readonly at: number;
}

export interface MotionResult {
  readonly reason: MotionReason;
  readonly candidate: MotionCandidate | null;
  readonly features: MotionFeatures | null;
}

const magnitude = (s: MotionSample): number => Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z);
const none = (reason: MotionReason, features: MotionFeatures | null = null): MotionResult => ({ reason, candidate: null, features });

const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

export function detectMotion(input: readonly MotionSample[]): MotionResult {
  const samples = [...input].sort((a, b) => a.t - b.t);
  if (samples.length < MIN_SAMPLES) return none('TOO_FEW_SAMPLES');
  const gaps = samples.slice(1).map((s, i) => s.t - samples[i].t);
  if (median(gaps) > MAX_MEDIAN_INTERVAL_MS) return none('SAMPLING_TOO_COARSE');

  const m = samples.map(magnitude);
  const peakG = Math.max(...m);
  if (peakG < IMPACT_FLOOR_G) return none('NO_IMPACT');

  // Impact REGIONS: runs at or above the floor, separated by anything lower.
  const regions: { from: number; to: number; peak: number }[] = [];
  for (let i = 0; i < m.length; i++) {
    if (m[i] < IMPACT_FLOOR_G) continue;
    const last = regions[regions.length - 1];
    if (last && last.to === i - 1) { last.to = i; last.peak = Math.max(last.peak, m[i]); } else regions.push({ from: i, to: i, peak: m[i] });
  }
  const sustainedMs = samples.reduce((ms, s, i) => (i > 0 && m[i] >= SUSTAINED_G ? ms + (s.t - samples[i - 1].t) : ms), 0);
  if (regions.length >= REPEATED_IMPACTS || sustainedMs >= SUSTAINED_MS) return none('REPEATED_PATTERN', { peakG, freeFallMs: 0, stillness: 0, impacts: regions.length });

  const main = regions.reduce((a, b) => (b.peak > a.peak ? b : a));
  const impactStart = samples[main.from].t;
  const impactEnd = samples[main.to].t;

  // Free fall: the longest run of near-zero readings that ENDS within 300 ms before the impact.
  let freeFallMs = 0;
  let start = -1;
  let end = -1;
  const closeRun = () => {
    if (start >= 0 && impactStart - samples[end].t <= FREE_FALL_TO_IMPACT_MS) freeFallMs = Math.max(freeFallMs, samples[end].t - samples[start].t);
    start = -1;
  };
  for (let i = 0; i < main.from; i++) {
    if (m[i] < FREE_FALL_G) { if (start < 0) start = i; end = i; } else closeRun();
  }
  closeRun();

  const settled = samples.filter(s => s.t >= impactEnd + SETTLE_MS);
  const stillness = settled.length < MIN_STILL_SAMPLES ? 0 : settled.filter(s => Math.abs(magnitude(s) - 1) < STILL_BAND_G).length / settled.length;
  const features: MotionFeatures = { peakG, freeFallMs, stillness, impacts: regions.length };

  if (freeFallMs >= FREE_FALL_MIN_MS && peakG >= FALL_MIN_PEAK_G) {
    const confidence = Math.min(FALL_CONFIDENCE_CEILING,
      0.35 + (freeFallMs >= 300 ? 0.15 : 0) + (peakG >= 3.5 ? 0.25 : 0.1) + (stillness >= 0.8 ? 0.25 : stillness >= 0.5 ? 0.1 : 0));
    return { reason: 'CANDIDATE', features, candidate: { kind: 'fall', label: 'free_fall_then_impact', confidence, modelId: MOTION_FALL_MODEL, at: impactStart } };
  }
  if (freeFallMs < FREE_FALL_MIN_MS && peakG >= IMPACT_MIN_PEAK_G) {
    const confidence = Math.min(IMPACT_CONFIDENCE_CEILING, 0.5 + (peakG >= 6 ? 0.2 : 0) + (stillness >= 0.8 ? 0.2 : 0) + 0.1);
    return { reason: 'CANDIDATE', features, candidate: { kind: 'impact', label: 'high_g_impact', confidence, modelId: MOTION_IMPACT_MODEL, at: impactStart } };
  }
  return none('NOT_A_CANDIDATE', features);
}

/** The signal for the decision engine. `at` is the impact on the caller's clock; the engine rejects a stale one. */
export function motionSignal(c: MotionCandidate, at: number, context: SignalContext): SafetySignal {
  return { kind: c.kind, label: c.label, confidence: c.confidence, modelId: c.modelId, at, onDevice: true, context };
}
