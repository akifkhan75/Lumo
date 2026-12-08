import { describe, expect, it } from 'vitest';
import { LOW_BATTERY_PCT, NOTHING_TO_GAIN_MS, QUIET_AFTER_MS, quietAfterLowBattery, type WatchdogInput } from './watchdog';

const NOW = 1_800_000_000_000;
const fire: WatchdogInput = {
  state: 'ACTIVE', lastBatteryPct: 6, lastHeardAt: NOW - QUIET_AFTER_MS - 1000, checkInDueAt: NOW + NOTHING_TO_GAIN_MS + 60_000, alreadyAdvanced: false, now: NOW,
};
const d = (o: Partial<WatchdogInput>) => quietAfterLowBattery({ ...fire, ...o });

describe('the phone-went-quiet watchdog', () => {
  it('fires for a running journey whose last reading was nearly empty and which has been quiet long enough', () => {
    expect(d({})).toEqual({ fire: true, reason: 'FIRE' });
  });

  it('only a journey that is ACTIVE: a due, grace, escalating, alerted or ended one is already past this', () => {
    for (const state of ['CREATED', 'CHECK_IN_DUE', 'GRACE', 'ESCALATING', 'ALERTED', 'ARRIVED', 'CLOSED', 'SUSPENDED', 'CANCELLED', 'EXPIRED'] as const) {
      expect(d({ state })).toEqual({ fire: false, reason: 'NOT_ACTIVE' });
    }
  });

  it('at most once per journey', () => {
    expect(d({ alreadyAdvanced: true })).toEqual({ fire: false, reason: 'ALREADY_USED' });
  });

  it('with no battery reading (none sent, or the phone was charging) or nothing ever heard, it does nothing', () => {
    expect(d({ lastBatteryPct: null })).toEqual({ fire: false, reason: 'NO_READING' });
    expect(d({ lastHeardAt: null })).toEqual({ fire: false, reason: 'NO_READING' });
  });

  it('a battery above the threshold is never evidence of a dead phone, only at or below it', () => {
    expect(d({ lastBatteryPct: LOW_BATTERY_PCT + 1 })).toEqual({ fire: false, reason: 'BATTERY_OK' });
    expect(d({ lastBatteryPct: LOW_BATTERY_PCT }).fire).toBe(true);
    expect(d({ lastBatteryPct: 0 }).fire).toBe(true);
  });

  it('silence shorter than a locked pocket proves nothing', () => {
    expect(d({ lastHeardAt: NOW - QUIET_AFTER_MS + 1 })).toEqual({ fire: false, reason: 'NOT_QUIET_LONG_ENOUGH' });
    expect(d({ lastHeardAt: NOW - QUIET_AFTER_MS }).fire).toBe(true);
  });

  it('when the real check-in is close anyway, it leaves the ordinary path alone', () => {
    expect(d({ checkInDueAt: NOW + NOTHING_TO_GAIN_MS })).toEqual({ fire: false, reason: 'DEADLINE_SOON' });
    expect(d({ checkInDueAt: NOW - 1000 })).toEqual({ fire: false, reason: 'DEADLINE_SOON' });
    expect(d({ checkInDueAt: NOW + NOTHING_TO_GAIN_MS + 1 }).fire).toBe(true);
    expect(d({ checkInDueAt: null }).fire).toBe(true); // a journey with no deadline: bringing one forward is the whole point
  });
});
