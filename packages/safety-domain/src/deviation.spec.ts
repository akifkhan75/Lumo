import { describe, expect, it } from 'vitest';
import type { LatLng } from './geo';
import { ACCURACY_FACTOR, DEVIATION_RULES, FRESH_MS, MAX_ACCURACY_M, MIN_EPISODE_FIXES, MIN_FIXES, detectDeviation, type DeviationFix } from './deviation';

/** The point `metres` due north of `from`. */
const destinationPoint = (from: LatLng, metres: number): LatLng => ({ latitude: from.latitude + metres / 111_195, longitude: from.longitude });

const DEST = { latitude: 33.7, longitude: 73.05 };
const NOW = 1_800_000_000_000;
const MIN = 60_000;
/** A fix `metres` from the destination (due north), captured `minutesAgo` before NOW, with the given accuracy. */
const fix = (metres: number, minutesAgo: number, accuracyM = 10): DeviationFix => ({ ...destinationPoint(DEST, metres), accuracyM, capturedAt: NOW - minutesAgo * MIN });
const run = (kind: Parameters<typeof detectDeviation>[0]['kind'], fixes: DeviationFix[], destination: typeof DEST | null = DEST) => detectDeviation({ kind, destination, fixes, now: NOW });

// Approaching, then clearly heading away and staying away for 12 minutes: a walk home that goes wrong.
const wrongWay = [fix(2000, 40), fix(1500, 34), fix(1000, 28), fix(1900, 14), fix(2400, 10), fix(2900, 5), fix(3300, 1)];

describe('route deviation without a route', () => {
  it('flags a walk that was getting closer and then keeps getting further away', () => {
    const r = run('walk_home', wrongWay);
    expect(r).toMatchObject({ deviated: true, reason: 'DEVIATED' });
    expect(r.offRouteDistanceM).toBeGreaterThan(2000);
    expect(r.deviationForMs).toBeGreaterThanOrEqual(DEVIATION_RULES.walk_home!.persistMs);
    expect(r.gpsAccuracyM).toBe(10);
  });

  it('only for the kinds where a destination means something: an outdoor loop, a trip and a custom timer are never judged', () => {
    for (const kind of ['outdoor', 'travel', 'custom'] as const) expect(run(kind, wrongWay)).toMatchObject({ deviated: false, reason: 'NOT_FOR_KIND' });
    expect(Object.keys(DEVIATION_RULES).sort()).toEqual(['date', 'ride', 'walk_home']);
  });

  it('with no destination there is nothing to measure against', () => {
    expect(run('walk_home', wrongWay, null)).toMatchObject({ deviated: false, reason: 'NO_DESTINATION' });
  });

  it('a single off-route fix, drift or a shop never counts, however far', () => {
    const f = [fix(1500, 40), fix(1200, 30), fix(900, 20), fix(5000, 10), fix(800, 5), fix(700, 1)];
    expect(run('walk_home', f)).toMatchObject({ deviated: false, reason: 'NOT_RETREATING' });
  });

  it('one fix back near the best progress ends the run: a detour that comes back is not a deviation', () => {
    const f = [fix(1000, 40), fix(2200, 24), fix(2400, 18), fix(1100, 12), fix(2300, 6), fix(2500, 1)];
    expect(run('walk_home', f)).toMatchObject({ deviated: false });
  });

  it('a short retreat is not enough: it has to last', () => {
    const f = [fix(1000, 40), fix(1900, 6), fix(2100, 4), fix(2300, 2), fix(2600, 0)];
    expect(run('walk_home', f)).toMatchObject({ deviated: false, reason: 'TOO_SHORT' });
  });

  it('too few fixes, or too few in the run, is not enough', () => {
    expect(run('walk_home', wrongWay.slice(0, MIN_FIXES - 1))).toMatchObject({ deviated: false, reason: 'TOO_FEW_FIXES' });
    const two = [fix(1000, 40), fix(1100, 30), fix(2500, 9), fix(3000, 0)];
    expect(MIN_EPISODE_FIXES).toBe(3);
    expect(run('walk_home', two)).toMatchObject({ deviated: false, reason: 'NOT_RETREATING' });
  });

  it('an imprecise fix is not evidence either way: it is ignored, so it can neither start a deviation nor hide one', () => {
    const noisy = [...wrongWay, fix(100, 0, MAX_ACCURACY_M + 1)]; // claims to be right at the destination, but could be anywhere
    expect(run('walk_home', noisy)).toMatchObject({ deviated: true });
    const onlyNoisy = wrongWay.map(f => ({ ...f, accuracyM: MAX_ACCURACY_M + 1 }));
    expect(run('walk_home', onlyNoisy)).toMatchObject({ deviated: false, reason: 'TOO_FEW_FIXES' });
  });

  it('the margin grows with the fixes\' own error: a loose fix must be further out to count', () => {
    // 700 m further than the best is a retreat at 10 m accuracy (margin 400 m), but not at 90 m (margin 3 x 90 = 270, still < 400, so this one still is)...
    const loose = (acc: number) => [fix(1000, 40, acc), fix(1000, 30, acc), fix(1500, 14, acc), fix(1560, 8, acc), fix(1600, 1, acc)];
    expect(run('walk_home', loose(10))).toMatchObject({ deviated: true });
    expect(ACCURACY_FACTOR * MAX_ACCURACY_M).toBe(300); // 3 x the worst allowed error is below the walk's 400 m margin, so the margin is the larger
    // ...and for a ride (1000 m) the same movement is nothing
    expect(run('ride', loose(10))).toMatchObject({ deviated: false });
  });

  it('a stale upload is not where the person is now', () => {
    const old = wrongWay.map(f => ({ ...f, capturedAt: f.capturedAt - (FRESH_MS + 1000) }));
    expect(run('walk_home', old)).toMatchObject({ deviated: false, reason: 'STALE' });
    expect(run('walk_home', wrongWay).deviated).toBe(true);
  });

  it('fixes may arrive in any order', () => {
    expect(run('walk_home', [...wrongWay].reverse())).toMatchObject({ deviated: true });
  });

  it('the margin is judged against the best progress, even when that was the first fix', () => {
    const startedWrong = [fix(1000, 40), fix(1500, 20), fix(1800, 12), fix(2200, 6), fix(2600, 1)];
    expect(run('walk_home', startedWrong)).toMatchObject({ deviated: true });
  });
});
