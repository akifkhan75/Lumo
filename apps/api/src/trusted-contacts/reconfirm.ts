/**
 * Re-confirming who can reach you (PRO-8, docs/specs/CONSENT_RECONFIRMATION.md). Pure: no clock (the caller passes `now`), no I/O.
 *
 * The stalkerware inversion (EDGE_CASES C3) is a person who set Lumo up, or had it set up for them, with someone they would not now choose as a contact, and who
 * has long stopped looking. So every contact the person has agreed to alert has a date by which the PERSON is asked to say "still right", and the screen that asks
 * shows what that contact actually receives, so a surprise is visible.
 *
 * What an unanswered question does is the point of the design, and it is deliberately NOT "stop alerting them":
 *  - an SOS and a missed check-in go to a contact whose confirmation is overdue, always: a missed alert is the worse failure, and someone who ignores a reminder is far more
 *    likely busy than endangered;
 *  - the OPTIONAL standing grant of medical details to that contact is paused once the question has gone a month unanswered, and comes back the moment it is answered.
 */
const DAY = 24 * 60 * 60 * 1000;
/** How long a confirmation lasts. */
export const RECONFIRM_EVERY_MS = 90 * DAY;
/** The review is called "soon" this long before it is due. */
export const REVIEW_SOON_MS = 14 * DAY;
/** After the question has been due this long without an answer, optional medical-details sharing with that contact is paused. */
export const PROFILE_PAUSE_AFTER_MS = 30 * DAY;

export type ReviewState = 'ok' | 'soon' | 'overdue';

export interface ConsentDates {
  readonly grantedAt: Date;
  readonly reconfirmedAt: Date | null;
  readonly reconfirmDueAt: Date | null;
}

/** When this contact must next be confirmed. Consent given before this existed has no date stored: it counts from when it was granted. */
export function dueAt(c: ConsentDates): Date {
  return c.reconfirmDueAt ?? new Date((c.reconfirmedAt ?? c.grantedAt).getTime() + RECONFIRM_EVERY_MS);
}

export function reviewState(c: ConsentDates, now: Date): ReviewState {
  const left = dueAt(c).getTime() - now.getTime();
  return left <= 0 ? 'overdue' : left <= REVIEW_SOON_MS ? 'soon' : 'ok';
}

/** The date a confirmation made at `now` runs to. */
export const nextDue = (now: Date): Date => new Date(now.getTime() + RECONFIRM_EVERY_MS);

/** Has the question gone unanswered long enough that optional medical-details sharing with this contact is paused? Emergency alerts are never affected by this. */
export const profilePaused = (c: ConsentDates, now: Date): boolean => now.getTime() - dueAt(c).getTime() >= PROFILE_PAUSE_AFTER_MS;
