/**
 * Speed history for crash detection (KI-152). A crash STOPS the phone, so the speed that matters is the one just BEFORE the impact, not at the moment it is judged
 * (3 s later, when the person is already still). Pure: no clock, no sensor.
 */
export interface SpeedSample {
  readonly t: number;
  readonly mps: number;
}

/** How far back before the impact a speed still counts. */
export const SPEED_LOOKBACK_MS = 20_000;
/** Samples are kept this long, no longer: nothing here is stored or sent. */
export const SPEED_KEEP_MS = 60_000;

/** A platform speed is usable only if it is a finite number of zero or more (iOS reports -1 for "unknown"). Unknown is never 0. */
export const usableSpeed = (s: unknown): s is number => typeof s === 'number' && Number.isFinite(s) && s >= 0;

export const trimSpeeds = (samples: readonly SpeedSample[], now: number): SpeedSample[] => samples.filter(s => now - s.t <= SPEED_KEEP_MS);

/** The highest speed in the lookback before `at`; undefined when there is none (so an impact can ask, never count down). */
export function speedBefore(samples: readonly SpeedSample[], at: number): number | undefined {
  const inWindow = samples.filter(s => s.t <= at && at - s.t <= SPEED_LOOKBACK_MS);
  return inWindow.length === 0 ? undefined : Math.max(...inWindow.map(s => s.mps));
}
