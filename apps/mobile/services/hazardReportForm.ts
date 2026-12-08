import { ApiError } from '@lumo/api-client';
import { HAZARD_PUBLIC_TYPES, HAZARD_TTL_DAYS } from '@lumo/safety-domain';
import type { HazardReport } from '@lumo/types';
import type { Fix } from './locationFormat';

/**
 * The "report a condition" form (docs/specs/HAZARD_REPORT_FORM.md). Pure: no clock, no network. It decides whether a position is good enough to report FROM, and turns each answer the
 * server can give into words that say exactly what happened and no more.
 *
 * A report is made where the person IS: the position is the device's own fix, not a point picked on a map, because a report about a place the person is not at is the easiest thing to fake.
 */
export const REPORT_TYPES = HAZARD_PUBLIC_TYPES;

/** A report is made from a fix this fresh and this precise, or not at all. Tighter than the general "current" limit: a place is pinned to where you stand. */
export const REPORT_MAX_FIX_AGE_MS = 2 * 60 * 1000;
export const REPORT_MAX_ACCURACY_M = 100;

export type Readiness = { ok: true } | { ok: false; why: 'none' | 'stale' | 'imprecise'; message: string };

export function readiness(fix: Fix | null, now: number): Readiness {
  if (!fix) return { ok: false, why: 'none', message: 'Waiting for your position. A report is made from where you are standing.' };
  if (now - fix.capturedAt > REPORT_MAX_FIX_AGE_MS) return { ok: false, why: 'stale', message: 'Your position is out of date. Wait a moment for a new one, or move to where the condition is.' };
  if (fix.accuracyM > REPORT_MAX_ACCURACY_M) return { ok: false, why: 'imprecise', message: `Your position is only accurate to about ${Math.round(fix.accuracyM)} m, which is too rough to pin a condition to a place. Try near a window or outdoors.` };
  return { ok: true };
}

/** How long a report of this type stays up on its own (decay is mandatory). */
export const daysUp = (type: (typeof REPORT_TYPES)[number]): number => HAZARD_TTL_DAYS[type];

export type SubmitOutcome =
  | { kind: 'duplicate'; existing: HazardReport; mine: boolean; message: string }
  | { kind: 'refused'; message: string }
  | { kind: 'not_sent'; message: string };

const isHazardLike = (x: unknown): x is HazardReport => typeof x === 'object' && x !== null && typeof (x as HazardReport).id === 'string';

/**
 * What a failed submit means. The server's own words are shown for a refusal (an account that is too new, too many reports): they say why and when to try again. A duplicate hands back the
 * existing report so it can be confirmed. Anything else, including a timeout, is "not sent", never a success and never a guess about whether the server got it.
 */
export function submitOutcome(err: unknown): SubmitOutcome {
  if (err instanceof ApiError && err.kind === 'http') {
    const body = err.body as { existing?: unknown; mine?: unknown } | null;
    if (err.status === 409 && body && isHazardLike(body.existing)) {
      return { kind: 'duplicate', existing: body.existing, mine: body.mine === true, message: err.message };
    }
    if (err.status === 401) return { kind: 'not_sent', message: 'You are signed out. Nothing was reported. Sign in and try again.' };
    return { kind: 'refused', message: err.message };
  }
  return { kind: 'not_sent', message: 'Lumo could not be reached. Nothing was reported. Try again when you have a connection.' };
}
