import { describe, expect, it } from 'vitest';
import { HAZARD_CONFIRMATION_FLOOR, HAZARD_SOURCES, HAZARD_TTL_DAYS, HAZARD_TYPES, hazardExpiresAt, hazardInfluencesRouting, isHazardLive } from './hazard';

const DAY = 24 * 60 * 60 * 1000;

describe('hazard policy', () => {
  it('has a decay time for every type — decay is mandatory (ADR-0010)', () => {
    expect(Object.keys(HAZARD_TTL_DAYS).sort()).toEqual([...HAZARD_TYPES].sort());
    for (const t of HAZARD_TYPES) expect(HAZARD_TTL_DAYS[t]).toBeGreaterThan(0);
  });

  it('keeps the values the API shipped with', () => {
    expect(HAZARD_TTL_DAYS).toEqual({
      POOR_LIGHTING: 30, OBSTRUCTED_PATH: 7, BROKEN_INFRASTRUCTURE: 60, UNSAFE_CROSSING: 90,
      THEFT_REPORTED: 14, HARASSMENT_REPORTED: 14, AGGRESSION_REPORTED: 14, OTHER: 7,
    });
  });

  it('computes expiry from the moment of reporting or re-confirming', () => {
    expect(hazardExpiresAt('POOR_LIGHTING', 1000)).toBe(1000 + 30 * DAY);
    expect(hazardExpiresAt('OBSTRUCTED_PATH', 0)).toBe(7 * DAY);
  });

  it('serves a report only while its expiry is in the future', () => {
    expect(isHazardLive(1000, 999)).toBe(true);
    expect(isHazardLive(1000, 1000)).toBe(false); // expired exactly now is expired
    expect(isHazardLive(1000, 1001)).toBe(false);
  });

  describe('which reports may influence routing', () => {
    it('a lone community report must not steer anything', () => {
      expect(hazardInfluencesRouting('COMMUNITY', 0)).toBe(false);
      expect(hazardInfluencesRouting('COMMUNITY', HAZARD_CONFIRMATION_FLOOR - 1)).toBe(false);
    });
    it('a community report that has met the confirmation floor may', () => {
      expect(hazardInfluencesRouting('COMMUNITY', HAZARD_CONFIRMATION_FLOOR)).toBe(true);
    });
    it('a verified source is trusted without community confirmation', () => {
      expect(hazardInfluencesRouting('VERIFIED_PARTNER', 0)).toBe(true);
      expect(hazardInfluencesRouting('OFFICIAL_FEED', 0)).toBe(true);
    });
    it('covers every source', () => {
      expect(HAZARD_SOURCES).toHaveLength(3);
    });
  });

  it('the confirmation floor is 3', () => {
    expect(HAZARD_CONFIRMATION_FLOOR).toBe(3);
  });
});

import { NEARBY_RADIUS_MAX_M, boundingBox, hazardConfidence, haversineMetres } from './hazard';

describe('haversineMetres', () => {
  it('is zero for the same point and symmetric', () => {
    const a = { latitude: 51.5074, longitude: -0.1278 };
    const b = { latitude: 51.5155, longitude: -0.0922 };
    expect(haversineMetres(a, a)).toBe(0);
    expect(haversineMetres(a, b)).toBeCloseTo(haversineMetres(b, a), 6);
  });
  it('matches known distances closely: London to Paris is about 344 km; one degree of latitude is about 111.2 km', () => {
    const km = haversineMetres({ latitude: 51.5074, longitude: -0.1278 }, { latitude: 48.8566, longitude: 2.3522 }) / 1000;
    expect(km).toBeGreaterThan(340); expect(km).toBeLessThan(348);
    expect(haversineMetres({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo(111_195, -2);
  });
  it('measures across the antimeridian the short way', () => {
    expect(haversineMetres({ latitude: 0, longitude: 179.9 }, { latitude: 0, longitude: -179.9 })).toBeLessThan(25_000);
  });
  it('never returns NaN from rounding on antipodal points', () => {
    expect(Number.isNaN(haversineMetres({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 }))).toBe(false);
  });
});

describe('boundingBox', () => {
  const contains = (b: ReturnType<typeof boundingBox>, p: { latitude: number; longitude: number }) =>
    p.latitude >= b.minLatitude && p.latitude <= b.maxLatitude && b.longitudeRanges.some(([lo, hi]) => p.longitude >= lo && p.longitude <= hi);

  it('contains every point inside the circle, and is tight enough to be a useful pre-filter', () => {
    const centre = { latitude: 33.6844, longitude: 73.0479 };
    const box = boundingBox(centre, 2000);
    for (const bearing of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const d = 1990 / 111_320;
      const p = { latitude: centre.latitude + d * Math.cos((bearing * Math.PI) / 180), longitude: centre.longitude + (d * Math.sin((bearing * Math.PI) / 180)) / Math.cos((centre.latitude * Math.PI) / 180) };
      if (haversineMetres(centre, p) <= 2000) expect(contains(box, p)).toBe(true);
    }
    expect(box.longitudeRanges).toHaveLength(1);
    expect(box.maxLatitude - box.minLatitude).toBeLessThan(0.05);
  });
  it('splits into two ranges across the antimeridian, in either direction, each within -180..180', () => {
    const east = boundingBox({ latitude: 0, longitude: 179.99 }, 5000);
    expect(east.longitudeRanges).toHaveLength(2);
    expect(contains(east, { latitude: 0, longitude: -179.99 })).toBe(true);
    const west = boundingBox({ latitude: 0, longitude: -179.99 }, 5000);
    expect(west.longitudeRanges).toHaveLength(2);
    expect(contains(west, { latitude: 0, longitude: 179.99 })).toBe(true);
    for (const r of [...east.longitudeRanges, ...west.longitudeRanges]) { expect(r[0]).toBeGreaterThanOrEqual(-180); expect(r[1]).toBeLessThanOrEqual(180); }
  });
  it('takes every longitude at a pole, and clamps latitude', () => {
    const pole = boundingBox({ latitude: 89.99, longitude: 10 }, 5000);
    expect(pole.longitudeRanges).toEqual([[-180, 180]]);
    expect(pole.maxLatitude).toBe(90);
    expect(boundingBox({ latitude: -89.999, longitude: 0 }, 500).minLatitude).toBe(-90);
    expect(boundingBox({ latitude: 90, longitude: 0 }, 100).longitudeRanges).toEqual([[-180, 180]]);
  });
  it('the largest allowed radius stays a valid box', () => {
    const b = boundingBox({ latitude: 60, longitude: 24 }, NEARBY_RADIUS_MAX_M);
    expect(b.minLatitude).toBeLessThan(b.maxLatitude);
  });
});

describe('hazardConfidence', () => {
  it('is a label: verified for a verified source, confirmed at the floor, otherwise unconfirmed', () => {
    expect(hazardConfidence('OFFICIAL_FEED', 0)).toBe('verified');
    expect(hazardConfidence('VERIFIED_PARTNER', 0)).toBe('verified');
    expect(hazardConfidence('COMMUNITY', HAZARD_CONFIRMATION_FLOOR)).toBe('confirmed');
    expect(hazardConfidence('COMMUNITY', HAZARD_CONFIRMATION_FLOOR - 1)).toBe('unconfirmed');
    expect(hazardConfidence('COMMUNITY', 0)).toBe('unconfirmed');
  });
});

import { HAZARD_MIN_ACCOUNT_AGE_DAYS, HAZARD_PEOPLE_TYPES, HAZARD_PUBLIC_TYPES, hazardDaysUntilEligible, isPublicHazardType } from './hazard';

describe('anti-abuse policy', () => {
  it('public and people types partition every type: nothing is in both, nothing is missing', () => {
    const all = [...HAZARD_PUBLIC_TYPES, ...HAZARD_PEOPLE_TYPES].sort();
    expect(all).toEqual([...HAZARD_TYPES].sort());
    expect(HAZARD_PUBLIC_TYPES.filter(t => (HAZARD_PEOPLE_TYPES as readonly string[]).includes(t))).toEqual([]);
  });
  it('only conditions of a place are public; what people did is not', () => {
    expect(isPublicHazardType('POOR_LIGHTING')).toBe(true);
    for (const t of HAZARD_PEOPLE_TYPES) expect(isPublicHazardType(t)).toBe(false);
    expect(isPublicHazardType('nonsense')).toBe(false);
  });
  it('a new account waits, rounding the wait UP in whole days, and an old enough one does not', () => {
    const now = 10 * DAY;
    expect(hazardDaysUntilEligible(now, now)).toBe(HAZARD_MIN_ACCOUNT_AGE_DAYS);
    expect(hazardDaysUntilEligible(now - DAY, now)).toBe(HAZARD_MIN_ACCOUNT_AGE_DAYS - 1);
    expect(hazardDaysUntilEligible(now - 2.5 * DAY, now)).toBe(1);
    expect(hazardDaysUntilEligible(now - HAZARD_MIN_ACCOUNT_AGE_DAYS * DAY, now)).toBe(0);
    expect(hazardDaysUntilEligible(now - 100 * DAY, now)).toBe(0);
  });
});
