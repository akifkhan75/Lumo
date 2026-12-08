/**
 * The countdown, mirrored from the server (apps/api incident.service `clampCountdown`) so the screen can show
 * the right number before the server answers. The SERVER is the authority: it clamps whatever is asked, owns the
 * deadline, and dispatches even if this app is killed. This only decides what to ASK for and what to display.
 */
export type SosTrigger = 'manual' | 'shake' | 'voice' | 'safeword' | 'crash' | 'fall';

export const MANUAL_COUNTDOWN_SECONDS = 3;
export const AUTOMATIC_COUNTDOWN_SECONDS = 10;
/**
 * A safeword is a deliberate act, so it gets the manual press's short window, not the automatic 10 s (the server allows 0 to 10 for it). It is NOT zero: the recogniser can mishear an unusual word and nothing
 * about it is measured (KI-154), so a few visible seconds to cancel remain. Owner decision to change; 0 is allowed by the server and the spec.
 */
export const SAFEWORD_COUNTDOWN_SECONDS = 3;

/** With a cancel PIN set, a manual press gets the same 10 s an automatic trigger does: a PIN cannot be typed in 3. (The server decides; this is what to ask for.) */
export const MANUAL_COUNTDOWN_WITH_PIN_SECONDS = 10;
export const countdownFor = (trigger: SosTrigger, cancelPinSet = false): number =>
  trigger === 'manual' ? (cancelPinSet ? MANUAL_COUNTDOWN_WITH_PIN_SECONDS : MANUAL_COUNTDOWN_SECONDS) : trigger === 'safeword' ? SAFEWORD_COUNTDOWN_SECONDS : AUTOMATIC_COUNTDOWN_SECONDS;

/** Whole seconds left, never negative; null if there is no deadline. */
export function secondsLeft(endsAtMs: number | null, nowMs: number): number | null {
  if (endsAtMs === null) return null;
  return Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));
}

export const TERMINAL = ['CLOSED', 'CANCELLED'] as const;
