import { describe, expect, it } from 'vitest';
import { entryProblems, KIND_LABELS, PLACE_KINDS, PLACE_TIERS, PLACES_DISCLAIMER, TIER_LABELS } from './tiers';

const ok = { name: 'City Hospital', kind: 'hospital', latitude: 33.68, longitude: 73.04, tier: 'official', source: 'Capital directory 2026-11', verifiedAt: '2026-11-30' };

describe('safety place entries', () => {
  it('a complete official entry is fine', () => expect(entryProblems(ok)).toEqual([]));
  it('every tier and kind has words for a person', () => {
    for (const t of PLACE_TIERS) expect(TIER_LABELS[t].length).toBeGreaterThan(5);
    for (const k of PLACE_KINDS) expect(KIND_LABELS[k].length).toBeGreaterThan(3);
  });
  it('official and partner need a verified date; community and unverified do not', () => {
    expect(entryProblems({ ...ok, verifiedAt: undefined })).toEqual(['official and partner entries need verifiedAt (an ISO date)']);
    expect(entryProblems({ ...ok, tier: 'partner', verifiedAt: 'soon' })).toEqual(['official and partner entries need verifiedAt (an ISO date)']);
    expect(entryProblems({ ...ok, tier: 'community', verifiedAt: undefined })).toEqual([]);
    expect(entryProblems({ ...ok, tier: 'unverified', verifiedAt: undefined })).toEqual([]);
  });
  it('a source is always required: a bare coordinate cannot claim anything', () => expect(entryProblems({ ...ok, source: ' ' })).toEqual(['source is required (where this entry came from)']));
  it('refuses a bad tier, kind, name and coordinates, listing each', () => {
    const p = entryProblems({ name: 'x', kind: 'castle', latitude: 91, longitude: -181, tier: 'gold', source: 'a source' });
    expect(p.join('|')).toMatch(/name must be/);
    expect(p.join('|')).toMatch(/kind must be/);
    expect(p.join('|')).toMatch(/latitude/);
    expect(p.join('|')).toMatch(/longitude/);
    expect(p.join('|')).toMatch(/tier must be/);
  });
  it('the disclaimer never calls a place safe and points to the emergency number', () => {
    expect(PLACES_DISCLAIMER).toMatch(/not checked that any of them is open or safe/);
    expect(PLACES_DISCLAIMER).toMatch(/emergency number/);
    for (const t of Object.values(TIER_LABELS)) expect(t.toLowerCase()).not.toMatch(/\bsafe\b/);
  });
});
