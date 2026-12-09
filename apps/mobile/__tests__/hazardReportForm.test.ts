import { ApiError } from '@lumo/api-client';
import { REPORT_MAX_ACCURACY_M, REPORT_MAX_FIX_AGE_MS, REPORT_TYPES, daysUp, readiness, submitOutcome } from '../services/hazardReportForm';

const NOW = 5_000_000;
const fix = (o: Partial<{ accuracyM: number; capturedAt: number }> = {}) => ({ latitude: 1, longitude: 2, accuracyM: 20, capturedAt: NOW - 1000, ...o });

describe('is the position good enough to report from', () => {
  it('ok when fresh and precise', () => expect(readiness(fix(), NOW)).toEqual({ ok: true }));
  it('no position, an old one, or a rough one is not', () => {
    expect(readiness(null, NOW)).toMatchObject({ ok: false, why: 'none' });
    expect(readiness(fix({ capturedAt: NOW - REPORT_MAX_FIX_AGE_MS - 1 }), NOW)).toMatchObject({ ok: false, why: 'stale' });
    const rough = readiness(fix({ accuracyM: 340 }), NOW);
    expect(rough).toMatchObject({ ok: false, why: 'imprecise' });
    expect((rough as { message: string }).message).toContain('340 m');
  });
  it('the edges are inside: exactly the limits are allowed', () => {
    expect(readiness(fix({ capturedAt: NOW - REPORT_MAX_FIX_AGE_MS }), NOW).ok).toBe(true);
    expect(readiness(fix({ accuracyM: REPORT_MAX_ACCURACY_M }), NOW).ok).toBe(true);
  });
});

describe('what a report is about', () => {
  it('only conditions of a place, each with a lifetime', () => {
    expect([...REPORT_TYPES].sort()).toEqual(['BROKEN_INFRASTRUCTURE', 'OBSTRUCTED_PATH', 'OTHER', 'POOR_LIGHTING', 'UNSAFE_CROSSING']);
    for (const t of REPORT_TYPES) expect(daysUp(t)).toBeGreaterThan(0);
  });
});

describe('what a failed submit means', () => {
  it('a duplicate hands back the existing report, and says whether it is the person\'s own', () => {
    const err = new ApiError('This has already been reported here. You can confirm it instead.', 'http', 409, false, { existing: { id: 'r1' }, mine: false });
    expect(submitOutcome(err)).toMatchObject({ kind: 'duplicate', mine: false, existing: { id: 'r1' } });
    expect(submitOutcome(new ApiError('You have already reported this here.', 'http', 409, false, { existing: { id: 'r2' }, mine: true }))).toMatchObject({ kind: 'duplicate', mine: true });
  });
  it('a 409 with no usable existing report is just a refusal, not a duplicate', () => {
    expect(submitOutcome(new ApiError('x', 'http', 409, false, { existing: 5 }))).toMatchObject({ kind: 'refused' });
    expect(submitOutcome(new ApiError('x', 'http', 409, false, null))).toMatchObject({ kind: 'refused' });
  });
  it('a refusal shows the server\'s own words (too new, too many)', () => {
    expect(submitOutcome(new ApiError('Your account is too new to take part yet. Try again in 2 days.', 'http', 403))).toEqual({ kind: 'refused', message: 'Your account is too new to take part yet. Try again in 2 days.' });
    expect(submitOutcome(new ApiError('You have reported a lot recently. Try again later.', 'http', 429)).kind).toBe('refused');
  });
  it('signed out, no connection, a timeout, or anything unexpected is "not sent": never a success', () => {
    expect(submitOutcome(new ApiError('x', 'http', 401))).toMatchObject({ kind: 'not_sent', message: expect.stringContaining('signed out') });
    for (const e of [new ApiError('t', 'timeout'), new ApiError('n', 'network'), new Error('boom'), 'weird', null]) {
      expect(submitOutcome(e)).toMatchObject({ kind: 'not_sent', message: expect.stringContaining('Nothing was reported') });
    }
  });
});
