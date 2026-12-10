import { describe, expect, it } from 'vitest';
import { contactLimit, contactSetAllowed, effectivePlan, FEATURE_KEYS, FEATURES, FREE_CONTACT_LIMIT, hasFeature, PLAN_FEATURES, PLAN_IDS } from './plans';
import { NoBillingProvider } from './billing-provider';

const T = new Date('2026-12-10T12:00:00Z');
const day = (n: number) => new Date(T.getTime() + n * 86_400_000);

describe('what can be put behind a plan', () => {
  it('names no emergency capability: help is not a feature key, so no plan can omit it', () => {
    const forbidden = /sos|trigger|shake|voice|crash|emergency|dial|panic|safeword|ledger|practice|hazard|fake.?call|siren|location_sharing|^journeys?$|^check_?ins?$|^contacts$/i;
    // Keys, not labels: a label may say "check-ins" or "journey history" for a paid extra; what matters is that no KEY is one of the free emergency capabilities.
    for (const k of FEATURE_KEYS) expect(k).not.toMatch(forbidden);
  });
  it('has no feature that tracks a person, so a plan cannot buy it', () => {
    for (const k of FEATURE_KEYS) expect(`${k} ${FEATURES[k]}`).not.toMatch(/track|monitor|surveil|silent|hidden|covert|stalk/i);
  });
  it('every plan includes everything the plan below it does (nothing paid is lost by moving up)', () => {
    for (const f of PLAN_FEATURES.plus) { expect(hasFeature('family', f)).toBe(true); expect(hasFeature('business', f)).toBe(true); }
  });
  it('free has no paid features; only family has circles; only business has org admin', () => {
    expect(PLAN_FEATURES.free).toEqual([]);
    expect(PLAN_IDS.filter((p) => hasFeature(p, 'family_circles'))).toEqual(['family']);
    expect(PLAN_IDS.filter((p) => hasFeature(p, 'org_admin'))).toEqual(['business']);
  });
});

describe('trusted-contact limit', () => {
  it('free is exactly 3; paid is unlimited', () => {
    expect(FREE_CONTACT_LIMIT).toBe(3);
    expect(contactLimit('free')).toBe(3);
    for (const p of ['plus', 'family', 'business'] as const) expect(contactLimit(p)).toBeNull();
  });
  it('free may reach the limit but not grow past it', () => {
    expect(contactSetAllowed('free', 0, 3)).toBe(true);
    expect(contactSetAllowed('free', 3, 3)).toBe(true);
    expect(contactSetAllowed('free', 3, 4)).toBe(false);
  });
  it('someone already over the limit keeps everyone, may shrink, and is only refused for growing', () => {
    expect(contactSetAllowed('free', 5, 5)).toBe(true);
    expect(contactSetAllowed('free', 5, 2)).toBe(true);
    expect(contactSetAllowed('free', 5, 6)).toBe(false);
  });
  it('paid is never refused', () => expect(contactSetAllowed('plus', 3, 50)).toBe(true));
});

describe('effective plan', () => {
  const sub = (o: Partial<{ plan: string; status: string; currentPeriodEnd: Date | null }> = {}) => ({ plan: 'plus', status: 'active', currentPeriodEnd: day(10), ...o });
  it('no subscription is free', () => expect(effectivePlan(null, T)).toBe('free'));
  it('an active paid plan is that plan', () => { expect(effectivePlan(sub(), T)).toBe('plus'); expect(effectivePlan(sub({ plan: 'family' }), T)).toBe('family'); });
  it('a grant with no end date does not lapse', () => expect(effectivePlan(sub({ currentPeriodEnd: null }), T)).toBe('plus'));
  it('past its end it falls back to FREE, the floor', () => { expect(effectivePlan(sub({ currentPeriodEnd: day(-1) }), T)).toBe('free'); expect(effectivePlan(sub({ currentPeriodEnd: T }), T)).toBe('free'); });
  it('cancelled or unknown status or plan is free; a late payment keeps the plan until the period ends', () => {
    expect(effectivePlan(sub({ status: 'canceled' }), T)).toBe('free');
    expect(effectivePlan(sub({ status: 'weird' }), T)).toBe('free');
    expect(effectivePlan(sub({ plan: 'platinum' }), T)).toBe('free');
    expect(effectivePlan(sub({ status: 'past_due' }), T)).toBe('plus');
  });
});

describe('no billing provider', () => {
  it('sells nothing, and says so', async () => {
    const p = new NoBillingProvider();
    expect(p.canPurchase).toBe(false);
    expect(p.name).toBe('none');
    expect(await p.currentFor()).toBeNull();
  });
});
