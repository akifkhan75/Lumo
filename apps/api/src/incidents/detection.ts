import type { DetectionRecord, DetectionSignal } from '@lumo/safety-domain';

/**
 * The detection record arrives from the device and is UNTRUSTED: it is rebuilt field by field from a whitelist, with bounds and a charset on every string, so nothing but the engine's own
 * categories and numbers can be stored (no free text, no transcript, nothing that could carry a position or a name). Anything that does not fit is DROPPED, never an error:
 * an SOS must not fail, or be delayed, over its own explanation (docs/specs/DETECTION_RECORD.md).
 */
const KINDS = ['wake_word', 'distress_phrase', 'safeword', 'audio_event', 'impact', 'fall'] as const;
const BANDS = ['low', 'medium', 'high'] as const;
const ACTIONS = ['IGNORE', 'LOG', 'RAISE_SENSITIVITY', 'CONFIRM', 'COUNTDOWN', 'ESCALATE_NOW'] as const;
const ID = /^[a-z0-9._-]{1,64}$/;
export const MAX_DETECTION_SIGNALS = 4;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const unit = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;
const oneOf = <T extends string>(list: readonly T[], x: unknown): x is T => typeof x === 'string' && (list as readonly string[]).includes(x);

function signal(x: unknown): DetectionSignal | null {
  if (!isObj(x)) return null;
  const { kind, label, modelId, confidence, band, usedBand, medium, high } = x;
  if (!oneOf(KINDS, kind) || typeof label !== 'string' || !ID.test(label) || typeof modelId !== 'string' || !ID.test(modelId)) return null;
  if (!unit(confidence) || !oneOf(BANDS, band) || !oneOf(BANDS, usedBand) || !unit(medium) || !unit(high) || medium > high) return null;
  return { kind, label, modelId, confidence, band, usedBand, medium, high };
}

export function parseDetection(raw: unknown): DetectionRecord | null {
  if (!isObj(raw) || raw.v !== 1 || !oneOf(ACTIONS, raw.action) || typeof raw.askedFirst !== 'boolean' || typeof raw.promoted !== 'boolean' || !Array.isArray(raw.signals)) return null;
  if (raw.signals.length > MAX_DETECTION_SIGNALS) return null;
  const signals = raw.signals.map(signal);
  if (signals.some(s => s === null)) return null;
  return { v: 1, action: raw.action, askedFirst: raw.askedFirst, promoted: raw.promoted, signals: signals as DetectionSignal[] };
}
