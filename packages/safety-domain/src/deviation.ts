import { distanceMetres, type LatLng } from './geo';
import type { SessionKind } from './types';

/**
 * Route deviation without a route (RES-14, docs/specs/ROUTE_DEVIATION.md). Pure: no clock, no I/O.
 *
 * A journey has a DESTINATION and no planned route, so "off the route" has no meaning. What can be seen is PROGRESS: how close to the destination the
 * person has got, and whether they are now clearly further away than their best, and staying so. Walking round a block, a diversion or a shop moves the
 * distance up and down; a person being taken somewhere else moves it up and keeps it up. So:
 *
 *  - It only looks at fixes precise enough to mean something (MAX_ACCURACY_M).
 *  - The best progress is the nearest trustworthy fix so far.
 *  - A fix is a RETREAT when it is further from the destination than that best by more than the retreat margin, AND than three times the fixes' own error.
 *  - A deviation is a run of the LATEST fixes that are all retreats, at least MIN_EPISODE_FIXES of them, spanning at least the persistence time. One fix
 *    back within the margin ends the run: a single off-route fix never counts, and GPS drift in a city is routine.
 *  - The latest fix must be recent, so an old upload is not mistaken for where the person is now.
 *
 * It does not say anyone is in danger. Its only effect is to ASK THE PERSON, early; contacts hear only if the person does not answer.
 */
export const MAX_ACCURACY_M = 100;
export const MIN_FIXES = 4;
export const MIN_EPISODE_FIXES = 3;
/** The latest fix may be no older than this, by the server's clock at upload. */
export const FRESH_MS = 10 * 60 * 1000;
export const ACCURACY_FACTOR = 3;

export interface DeviationRule { readonly retreatM: number; readonly persistMs: number }

/**
 * By kind. Not every journey has a destination worth the name: an outdoor loop or a long trip legitimately goes away from where it ends, so those have no
 * rule and are never judged. The numbers are judgement, not measurement (KI-148): a taxi detours further than a walker, and a meeting place is a place a
 * person can be taken away from.
 */
export const DEVIATION_RULES: Readonly<Partial<Record<SessionKind, DeviationRule>>> = {
  walk_home: { retreatM: 400, persistMs: 8 * 60 * 1000 },
  date: { retreatM: 400, persistMs: 10 * 60 * 1000 },
  ride: { retreatM: 1000, persistMs: 8 * 60 * 1000 },
};

export interface DeviationFix extends LatLng {
  readonly accuracyM: number;
  /** Epoch ms, the device's clock. Only differences between fixes are used. */
  readonly capturedAt: number;
}

export type DeviationReason = 'NOT_FOR_KIND' | 'NO_DESTINATION' | 'TOO_FEW_FIXES' | 'STALE' | 'NOT_RETREATING' | 'TOO_SHORT' | 'DEVIATED';

export interface DeviationResult {
  readonly deviated: boolean;
  readonly reason: DeviationReason;
  /** How much further from the destination than the best progress, metres. 0 unless deviated. */
  readonly offRouteDistanceM: number;
  /** The worst precision among the fixes that decided it, metres. */
  readonly gpsAccuracyM: number;
  /** How long the run of retreating fixes has lasted, ms. */
  readonly deviationForMs: number;
}

const no = (reason: DeviationReason): DeviationResult => ({ deviated: false, reason, offRouteDistanceM: 0, gpsAccuracyM: 0, deviationForMs: 0 });

export function detectDeviation(input: { kind: SessionKind; destination: LatLng | null; fixes: readonly DeviationFix[]; now: number }): DeviationResult {
  const rule = DEVIATION_RULES[input.kind];
  if (!rule) return no('NOT_FOR_KIND');
  if (!input.destination) return no('NO_DESTINATION');

  const fixes = input.fixes.filter(f => f.accuracyM <= MAX_ACCURACY_M).sort((a, b) => a.capturedAt - b.capturedAt);
  if (fixes.length < MIN_FIXES) return no('TOO_FEW_FIXES');
  const last = fixes[fixes.length - 1];
  if (input.now - last.capturedAt > FRESH_MS) return no('STALE');

  const dist = fixes.map(f => distanceMetres(f, input.destination as LatLng));
  const bestIndex = dist.indexOf(Math.min(...dist));
  const best = dist[bestIndex];
  const retreat = (i: number) => dist[i] > best + Math.max(rule.retreatM, ACCURACY_FACTOR * Math.max(fixes[i].accuracyM, fixes[bestIndex].accuracyM));

  // The run of retreats that ends at the latest fix. Anything that is not a retreat ends it.
  let first = fixes.length;
  while (first > 0 && retreat(first - 1)) first -= 1;
  const run = fixes.length - first;
  if (run < MIN_EPISODE_FIXES) return no('NOT_RETREATING');

  const span = last.capturedAt - fixes[first].capturedAt;
  if (span < rule.persistMs) return no('TOO_SHORT');

  const decided = fixes.slice(first);
  return {
    deviated: true,
    reason: 'DEVIATED',
    offRouteDistanceM: Math.round(dist[fixes.length - 1] - best),
    gpsAccuracyM: Math.max(...decided.map(f => f.accuracyM), fixes[bestIndex].accuracyM),
    deviationForMs: span,
  };
}
