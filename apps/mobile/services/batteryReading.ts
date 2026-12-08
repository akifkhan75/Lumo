/**
 * The battery reading that goes up with a position (RES-15, docs/specs/BATTERY_WATCHDOG.md). Pure.
 *
 * Null means "no reading", and that is deliberate for a phone that is plugged in: a low number on a charging phone is not evidence it is about to
 * die, and the server treats "no reading" as nothing to act on. Also null when the level is unknown (the platform reports -1).
 */
const CHARGING = 2; // expo-battery BatteryState.CHARGING
const FULL = 3; // expo-battery BatteryState.FULL

export function batteryReading(level: number, state: number): number | null {
  if (state === CHARGING || state === FULL) return null;
  if (!Number.isFinite(level) || level < 0 || level > 1) return null;
  return Math.round(level * 100);
}
