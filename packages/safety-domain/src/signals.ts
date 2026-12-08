/**
 * The decision engine (docs/specs/AI_SAFETY_SPEC.md §1 and §2, DET-4 to DET-7). Pure: no clock (`now` is injected), no I/O, no randomness, no model.
 *
 *   AI EMITS SIGNALS. A DETERMINISTIC ENGINE DECIDES. A HUMAN CONFIRMS.
 *
 * A detector (a keyword spotter, a classifier, a sensor sequence) produces a `SafetySignal`: what it heard or felt, how sure it is, and WHICH model and version said so. This module
 * turns signals into ONE action, by rules that can be read and tested, with thresholds supplied as DATA (per model, version and region, changeable without a release). No model is
 * consulted here, and no model output reaches an escalation except through these rules.
 *
 * What is guaranteed, and tested:
 *  - A signal from a model with no calibrated thresholds is UNMEASURED and does nothing. A feature nobody has measured is off, not shipped hopefully (EDGE_CASES A6).
 *  - Garbage never escalates: a confidence outside 0..1, a signal not made on the device, a stale signal, or one for a trigger the person has not enabled is ignored, and says why.
 *  - An AUDIO EVENT NEVER ESCALATES, alone or combined: its ceiling is a discreet confirmation. A dropped glass must not summon help.
 *  - Only a SAFEWORD, a deliberate act, escalates with no countdown.
 *  - Two independent signals promote the confidence one band; two readings of one kind do not.
 *  - Context (the hour, whether a session is running) never changes a band. Only speed is used, and only to say whether an impact is plausible.
 *  - A person's repeated cancellations of a trigger lower its sensitivity, and are reported so the person can be told. A safeword is never lowered.
 *  - Every decision carries the basis it rests on: signal, model and version, confidence, the thresholds used, the band, so any escalation can be reconstructed.
 */

export const SIGNAL_KINDS = ['wake_word', 'distress_phrase', 'safeword', 'audio_event', 'impact', 'fall'] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

export type Band = 'low' | 'medium' | 'high';
const BANDS: readonly Band[] = ['low', 'medium', 'high'];

export interface SignalContext {
  /** Whether a journey or check-in is running. Recorded; never changes a band. */
  readonly sessionActive: boolean;
  /** Metres per second, from the position when there is one. Used only to judge whether an impact is plausible. */
  readonly speedMps?: number;
  /** Recorded; never changes a band: night does not make a sound more dangerous. */
  readonly isNight: boolean;
}

export interface SafetySignal {
  readonly kind: SignalKind;
  /** What it was: 'scream', 'glass_break', 'wake_with_intent', 'crash', 'free_fall'... */
  readonly label: string;
  /** Calibrated, 0 to 1. Not a raw logit. */
  readonly confidence: number;
  /** Model and version, for audit: any escalation names the one that raised it. */
  readonly modelId: string;
  /** Epoch ms, by the device clock. */
  readonly at: number;
  /** True only if the processing happened on the phone. A signal that did not is refused: cloud inference needs its own explicit consent, and is not this path. */
  readonly onDevice: true;
  readonly context: SignalContext;
}

export interface BandThresholds {
  /** At or above this, a medium-confidence signal. */
  readonly medium: number;
  /** At or above this, a high-confidence signal. */
  readonly high: number;
}
/** Thresholds as data. A key is `modelId@regionId` (most specific) or `modelId`. */
export type ThresholdTable = Readonly<Record<string, BandThresholds>>;

export const WINDOW_MS = 30_000;
/** At or above this speed (about 22 km/h) an impact is plausibly a crash. Provisional: a judgement, not a measurement. */
export const CRASH_PLAUSIBLE_SPEED_MPS = 6;
/** This many cancellations of one trigger in the last day lowers its sensitivity one band. */
export const CANCELLATIONS_TO_LOWER = 2;
export const COUNTDOWN_SECONDS = 10;

export type Action = 'IGNORE' | 'LOG' | 'RAISE_SENSITIVITY' | 'CONFIRM' | 'COUNTDOWN' | 'ESCALATE_NOW';
const SEVERITY: readonly Action[] = ['IGNORE', 'LOG', 'RAISE_SENSITIVITY', 'CONFIRM', 'COUNTDOWN', 'ESCALATE_NOW'];

export type SignalStatus = 'COUNTED' | 'INVALID' | 'NOT_ON_DEVICE' | 'DISABLED' | 'STALE' | 'UNMEASURED';

export interface Basis {
  readonly kind: SignalKind;
  readonly label: string;
  readonly modelId: string;
  readonly confidence: number;
  readonly status: SignalStatus;
  /** The thresholds that were used; null when none were known. */
  readonly thresholds: BandThresholds | null;
  /** The band from the confidence and thresholds. */
  readonly band: Band | null;
  /** The band after cancellations and combination. */
  readonly usedBand: Band | null;
}

export interface SignalDecision {
  readonly action: Action;
  /** Seconds before it escalates if the person does not answer. 0 only for a safeword; null when nothing escalates. */
  readonly countdownSeconds: number | null;
  /** Short codes, for a person reading an audit: why this action and not another. */
  readonly reasons: readonly string[];
  readonly basis: readonly Basis[];
  /** The triggers whose sensitivity was lowered by the person's own cancellations, so the app can say so. */
  readonly sensitivityLowered: readonly SignalKind[];
  /** Whether two independent signals promoted the band. */
  readonly promoted: boolean;
}

export interface SignalDecisionInput {
  readonly signals: readonly SafetySignal[];
  readonly thresholds: ThresholdTable;
  readonly regionId: string;
  /** Which triggers the person has switched on AND the platform and the server's switch allow. A signal for any other is ignored. */
  readonly enabled: Readonly<Partial<Record<SignalKind, boolean>>>;
  /** Cancellations of each trigger in the last day. */
  readonly cancellationsLastDay?: Readonly<Partial<Record<SignalKind, number>>>;
  readonly now: number;
}

const wellFormed = (t: BandThresholds | undefined): t is BandThresholds => t !== undefined && t.medium > 0 && t.medium <= t.high && t.high <= 1;

/** The thresholds for a model in a region, or null if there are none (or they are malformed): an unmeasured model. */
export function thresholdsFor(table: ThresholdTable, modelId: string, regionId: string): BandThresholds | null {
  const exact = table[`${modelId}@${regionId}`];
  if (wellFormed(exact)) return exact;
  const general = table[modelId];
  return wellFormed(general) ? general : null;
}

export const bandOf = (confidence: number, t: BandThresholds): Band => (confidence >= t.high ? 'high' : confidence >= t.medium ? 'medium' : 'low');

const up = (b: Band): Band => BANDS[Math.min(BANDS.indexOf(b) + 1, BANDS.length - 1)];
const down = (b: Band): Band => BANDS[Math.max(BANDS.indexOf(b) - 1, 0)];

/** Is an impact at this speed plausibly a crash? With no speed known it is not: the answer is a question, not an escalation. */
export const impactPlausible = (c: SignalContext): boolean => c.speedMps !== undefined && c.speedMps >= CRASH_PLAUSIBLE_SPEED_MPS;

/** The spec's table (§2), for ONE signal at ONE band. Escalation is never decided here for audio. */
function actionFor(kind: SignalKind, band: Band, context: SignalContext): Action {
  switch (kind) {
    case 'safeword':
      return band === 'high' ? 'ESCALATE_NOW' : band === 'medium' ? 'CONFIRM' : 'LOG';
    case 'wake_word':
    case 'distress_phrase':
    case 'fall':
      return band === 'high' ? 'COUNTDOWN' : band === 'medium' ? 'CONFIRM' : 'LOG';
    case 'audio_event':
      return band === 'high' ? 'CONFIRM' : band === 'medium' ? 'RAISE_SENSITIVITY' : 'LOG';
    case 'impact':
      // High: a countdown only where a crash is plausible, else a question. Medium: a question where a crash is plausible (so a person lowered a band by earlier cancellations is
      // still ASKED after a hard impact at vehicle speed, not silently ignored), else only logged.
      return band === 'high' ? (impactPlausible(context) ? 'COUNTDOWN' : 'CONFIRM') : band === 'medium' && impactPlausible(context) ? 'CONFIRM' : 'LOG';
  }
}

export function decideSignals(input: SignalDecisionInput): SignalDecision {
  const assessed: Basis[] = input.signals.map(s => {
    const base = { kind: s.kind, label: s.label, modelId: s.modelId, confidence: s.confidence, thresholds: null, band: null, usedBand: null } as const;
    if (!Number.isFinite(s.confidence) || s.confidence < 0 || s.confidence > 1) return { ...base, status: 'INVALID' };
    if (s.onDevice !== true) return { ...base, status: 'NOT_ON_DEVICE' };
    if (input.enabled[s.kind] !== true) return { ...base, status: 'DISABLED' };
    if (input.now - s.at > WINDOW_MS || s.at - input.now > WINDOW_MS) return { ...base, status: 'STALE' };
    const t = thresholdsFor(input.thresholds, s.modelId, input.regionId);
    if (!t) return { ...base, status: 'UNMEASURED' };
    const band = bandOf(s.confidence, t);
    return { ...base, status: 'COUNTED', thresholds: t, band, usedBand: band };
  });

  const reasons: string[] = [];
  for (const b of assessed) if (b.status !== 'COUNTED') reasons.push(`${b.kind}:${b.status}`);

  // The person's own cancellations lower a trigger's sensitivity, one band. A safeword is a deliberate act and is never lowered.
  const lowered = new Set<SignalKind>();
  const counted = assessed.map((b, i) => {
    if (b.status !== 'COUNTED' || b.kind === 'safeword' || (input.cancellationsLastDay?.[b.kind] ?? 0) < CANCELLATIONS_TO_LOWER) return b;
    const was = b.usedBand as Band;
    const now = down(was);
    if (now !== was) lowered.add(b.kind);
    return { ...assessed[i], usedBand: now };
  });

  // Two INDEPENDENT signals (different kinds) promote the confidence one band. Two readings of one kind are one witness.
  const live = counted.filter(b => b.status === 'COUNTED');
  const promoted = new Set(live.map(b => b.kind)).size >= 2;
  const final = promoted ? counted.map(b => (b.status === 'COUNTED' ? { ...b, usedBand: up(b.usedBand as Band) } : b)) : counted;
  if (promoted) reasons.push('PROMOTED_BY_INDEPENDENT_SIGNALS');
  if (lowered.size > 0) reasons.push(`SENSITIVITY_LOWERED:${[...lowered].join(',')}`);

  let action = 'IGNORE' as Action; // widened: it is assigned inside the loop below
  for (let i = 0; i < input.signals.length; i++) {
    const b = final[i];
    if (b.status !== 'COUNTED') continue;
    const a = actionFor(b.kind, b.usedBand as Band, input.signals[i].context);
    reasons.push(`${b.kind}:${b.usedBand}->${a}`);
    if (SEVERITY.indexOf(a) > SEVERITY.indexOf(action)) action = a;
  }

  return {
    action,
    countdownSeconds: action === 'ESCALATE_NOW' ? 0 : action === 'COUNTDOWN' ? COUNTDOWN_SECONDS : null,
    reasons,
    basis: final,
    sensitivityLowered: [...lowered],
    promoted,
  };
}

/** One line for an audit trail or an incident's reason: the action and the signal, model, version, confidence and band it rests on. No coordinate, no audio, no text. */
export function explainSignalDecision(d: SignalDecision): string {
  const used = d.basis.filter(b => b.status === 'COUNTED').map(b => `${b.kind}/${b.label} ${b.modelId} ${b.confidence.toFixed(2)} ${b.band}${b.usedBand !== b.band ? `->${b.usedBand}` : ''}`);
  return `${d.action}${d.countdownSeconds === null ? '' : ` in ${d.countdownSeconds}s`}: ${used.join('; ') || 'no usable signal'}`;
}
