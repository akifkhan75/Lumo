import type { Action, Band, SignalDecision, SignalKind } from './signals';

/**
 * The record of HOW an automatic trigger decided (docs/specs/DETECTION_RECORD.md, Phase 3 exit: every escalation reconstructible to signal, model, version and threshold).
 * Pure. It carries categories and numbers only: no audio, no transcript, no position, no safeword, no sensor samples. The server stores a SANITISED copy on the incident.
 */
export interface DetectionSignal {
  readonly kind: SignalKind;
  readonly label: string;
  /** Model AND version: the id carries the version (e.g. `motion-rules-fall-v0`). */
  readonly modelId: string;
  /** Two decimals. */
  readonly confidence: number;
  /** The band from the confidence and the thresholds. */
  readonly band: Band;
  /** The band after the person's cancellations and combination: what the action was decided on. */
  readonly usedBand: Band;
  /** The thresholds that were in force. */
  readonly medium: number;
  readonly high: number;
}

export interface DetectionRecord {
  readonly v: 1;
  readonly action: Action;
  /** The person was asked "Are you OK?" before the alert started. */
  readonly askedFirst: boolean;
  /** Two independent signals promoted the band. */
  readonly promoted: boolean;
  readonly signals: readonly DetectionSignal[];
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Only the signals the engine actually COUNTED appear: an ignored or unmeasured one did not decide anything. */
export function detectionRecord(d: SignalDecision, askedFirst: boolean): DetectionRecord {
  const signals: DetectionSignal[] = [];
  for (const b of d.basis) {
    if (b.status === 'COUNTED' && b.thresholds && b.band && b.usedBand) {
      signals.push({ kind: b.kind, label: b.label, modelId: b.modelId, confidence: round2(b.confidence), band: b.band, usedBand: b.usedBand, medium: b.thresholds.medium, high: b.thresholds.high });
    }
  }
  return { v: 1, action: d.action, askedFirst, promoted: d.promoted, signals };
}

const NAME: Record<SignalKind, string> = {
  wake_word: 'The wake word', distress_phrase: 'A distress phrase', safeword: 'The safeword', audio_event: 'A sound', impact: 'A hard impact', fall: 'A fall',
};

/** One sentence for the person (and a reviewer): what it was, which model and version, how sure, and whether they were asked first. No label text from speech or audio. */
export function explainDetection(r: DetectionRecord): string {
  const parts = r.signals.map(s => `${NAME[s.kind]} was detected (${s.modelId}, confidence ${s.confidence.toFixed(2)}, ${s.usedBand}; thresholds ${s.medium.toFixed(2)} and ${s.high.toFixed(2)})`);
  const what = parts.length > 0 ? parts.join('; ') : 'An automatic trigger fired';
  return `${what}.${r.promoted ? ' Two independent signals agreed.' : ''}${r.askedFirst ? ' You were asked first.' : ''}`;
}

const PLAIN: Record<SignalKind, string> = {
  wake_word: 'your wake word was heard', distress_phrase: 'a call for help was heard', safeword: 'your safeword was heard', audio_event: 'a loud sound was heard', impact: 'a hard impact was felt', fall: 'a fall was detected',
};

/**
 * What the PERSON sees on the emergency screen when an automatic trigger started it: plain words, no model id or number. The technical line is `explainDetection`.
 * It says "may", not "was": a detector is a guess, and the screen has a Cancel right next to it.
 */
export function plainDetection(r: DetectionRecord): string {
  const what = r.signals.length > 0 ? r.signals.map(s => PLAIN[s.kind]).join(' and ') : 'something that looked like an emergency';
  return `Started automatically because ${what}. This may be a mistake.${r.askedFirst ? ' You were asked first.' : ''}`;
}
