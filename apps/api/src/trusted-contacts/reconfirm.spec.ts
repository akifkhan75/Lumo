import { describe, expect, it } from 'vitest';
import { PROFILE_PAUSE_AFTER_MS, RECONFIRM_EVERY_MS, REVIEW_SOON_MS, dueAt, nextDue, profilePaused, reviewState } from './reconfirm';

const NOW = new Date('2026-12-08T12:00:00Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);
const DAY = 86_400_000;

describe('when a contact has to be confirmed again', () => {
  it('uses the stored date; without one, counts 90 days from the last confirmation, or from the grant', () => {
    expect(dueAt({ grantedAt: at(-200 * DAY), reconfirmedAt: null, reconfirmDueAt: at(5 * DAY) })).toEqual(at(5 * DAY));
    expect(dueAt({ grantedAt: at(-10 * DAY), reconfirmedAt: null, reconfirmDueAt: null })).toEqual(at(-10 * DAY + RECONFIRM_EVERY_MS));
    expect(dueAt({ grantedAt: at(-300 * DAY), reconfirmedAt: at(-20 * DAY), reconfirmDueAt: null })).toEqual(at(-20 * DAY + RECONFIRM_EVERY_MS));
  });

  it('is ok well before, soon in the last two weeks, and overdue from the moment it is due', () => {
    const c = (days: number) => ({ grantedAt: at(-100 * DAY), reconfirmedAt: null, reconfirmDueAt: at(days * DAY) });
    expect(reviewState(c(60), NOW)).toBe('ok');
    expect(reviewState({ ...c(0), reconfirmDueAt: at(REVIEW_SOON_MS + 1000) }, NOW)).toBe('ok');
    expect(reviewState({ ...c(0), reconfirmDueAt: at(REVIEW_SOON_MS) }, NOW)).toBe('soon');
    expect(reviewState(c(1), NOW)).toBe('soon');
    expect(reviewState({ ...c(0), reconfirmDueAt: at(0) }, NOW)).toBe('overdue'); // due now is overdue
    expect(reviewState(c(-3), NOW)).toBe('overdue');
  });

  it('a confirmation made now lasts 90 days', () => {
    expect(nextDue(NOW).getTime() - NOW.getTime()).toBe(RECONFIRM_EVERY_MS);
  });

  it('pauses optional medical-details sharing only after the question has gone a month unanswered, and not a moment before', () => {
    const c = (sinceDueMs: number) => ({ grantedAt: at(-400 * DAY), reconfirmedAt: null, reconfirmDueAt: at(-sinceDueMs) });
    expect(profilePaused(c(PROFILE_PAUSE_AFTER_MS - 1000), NOW)).toBe(false);
    expect(profilePaused(c(PROFILE_PAUSE_AFTER_MS), NOW)).toBe(true);
    expect(profilePaused(c(-5 * DAY), NOW)).toBe(false); // not even due
  });
});
