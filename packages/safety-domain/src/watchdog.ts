import type { SessionState } from './session';

/**
 * The "phone went quiet" watchdog (RES-15, docs/specs/BATTERY_WATCHDOG.md). Pure: no clock, no I/O, no database.
 *
 * It decides ONE thing: should a running journey's check-in be brought forward to NOW, because the last thing heard from the phone was a nearly
 * empty battery and nothing has been heard since. It does not tell a contact anything. Bringing the check-in forward only asks the PERSON "are you
 * OK?" sooner; if they answer, nothing else happens, and if they do not, the ordinary grace period and escalation take over. That is the false
 * -positive guard: silence alone never reaches a contact.
 *
 * Why the thresholds are what they are. The app reports a position only while it is open in front of the person, so a locked phone in a pocket is
 * silent for a long time, all the time. Silence is therefore the NORMAL state, and QUIET_AFTER_MS is long enough to outlast it.
 */

/** At or below this the last reading counts as "nearly empty". */
export const LOW_BATTERY_PCT = 10;
/** How long nothing may be heard before a low reading is believed to mean the phone went off. Outlasts an ordinary locked pocket. */
export const QUIET_AFTER_MS = 20 * 60 * 1000;
/** If the real check-in is due within this, bringing it forward gains nothing: leave the ordinary path alone. */
export const NOTHING_TO_GAIN_MS = 10 * 60 * 1000;

export type WatchdogReason =
  | 'NOT_ACTIVE'
  | 'ALREADY_USED'
  | 'NO_READING'
  | 'BATTERY_OK'
  | 'NOT_QUIET_LONG_ENOUGH'
  | 'DEADLINE_SOON'
  | 'FIRE';

export interface WatchdogInput {
  readonly state: SessionState;
  /** Battery % on the last snapshot the server holds, or null: none, or the phone was charging so none was sent. */
  readonly lastBatteryPct: number | null;
  /** When the SERVER last heard a position for this journey (epoch ms, server clock), or null. */
  readonly lastHeardAt: number | null;
  readonly checkInDueAt: number | null;
  /** Set once the watchdog has already advanced this journey: it fires at most once per journey. */
  readonly alreadyAdvanced: boolean;
  readonly now: number;
}

export interface WatchdogDecision {
  readonly fire: boolean;
  readonly reason: WatchdogReason;
}

const no = (reason: WatchdogReason): WatchdogDecision => ({ fire: false, reason });

export function quietAfterLowBattery(i: WatchdogInput): WatchdogDecision {
  if (i.state !== 'ACTIVE') return no('NOT_ACTIVE');
  if (i.alreadyAdvanced) return no('ALREADY_USED');
  if (i.lastBatteryPct === null || i.lastHeardAt === null) return no('NO_READING');
  if (i.lastBatteryPct > LOW_BATTERY_PCT) return no('BATTERY_OK');
  if (i.now - i.lastHeardAt < QUIET_AFTER_MS) return no('NOT_QUIET_LONG_ENOUGH');
  if (i.checkInDueAt !== null && i.checkInDueAt - i.now <= NOTHING_TO_GAIN_MS) return no('DEADLINE_SOON');
  return { fire: true, reason: 'FIRE' };
}
