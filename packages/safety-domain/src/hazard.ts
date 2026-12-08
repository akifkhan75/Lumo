/**
 * Hazard-report policy that the device and the server must agree on
 * (ADR-0010). It lives here so they cannot disagree about whether a report is
 * live or whether it is allowed to steer anything.
 *
 * The type list is declared here, not imported from `@lumo/types` or Prisma,
 * because this package has no dependencies. The API asserts at compile time that
 * its Prisma enum and this list are the same set, so a new enum member without a
 * decay time fails the build.
 */

export const HAZARD_TYPES = [
  'POOR_LIGHTING',
  'OBSTRUCTED_PATH',
  'BROKEN_INFRASTRUCTURE',
  'UNSAFE_CROSSING',
  'THEFT_REPORTED',
  'HARASSMENT_REPORTED',
  'AGGRESSION_REPORTED',
  'OTHER',
] as const;
export type HazardTypeKey = (typeof HAZARD_TYPES)[number];

export const HAZARD_SOURCES = ['COMMUNITY', 'VERIFIED_PARTNER', 'OFFICIAL_FEED'] as const;
export type HazardSourceKey = (typeof HAZARD_SOURCES)[number];

/**
 * How long an observation of each condition stays current. Decay is mandatory:
 * a report with no expiry becomes a permanent mark on a place, which is the
 * failure mode ADR-0010 exists to remove.
 *
 * The values differ by physics, not by how alarming the type sounds. A kerb stays
 * broken for weeks; a blocked path is usually cleared in days.
 */
export const HAZARD_TTL_DAYS: Readonly<Record<HazardTypeKey, number>> = {
  POOR_LIGHTING: 30,
  OBSTRUCTED_PATH: 7,
  BROKEN_INFRASTRUCTURE: 60,
  UNSAFE_CROSSING: 90,
  THEFT_REPORTED: 14,
  HARASSMENT_REPORTED: 14,
  AGGRESSION_REPORTED: 14,
  OTHER: 7,
};

/** Independent confirmations before a community report may influence routing. */
export const HAZARD_CONFIRMATION_FLOOR = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a report made (or re-confirmed) at `fromMs` stops being current. */
export const hazardExpiresAt = (type: HazardTypeKey, fromMs: number): number => fromMs + HAZARD_TTL_DAYS[type] * DAY_MS;

/** A report is served only while its expiry is in the future. */
export const isHazardLive = (expiresAtMs: number, nowMs: number): boolean => expiresAtMs > nowMs;

/**
 * A lone community report is displayed but must not steer anything. A verified
 * source is trusted without community confirmation.
 */
export const hazardInfluencesRouting = (source: HazardSourceKey, confirmationCount: number): boolean =>
  source !== 'COMMUNITY' || confirmationCount >= HAZARD_CONFIRMATION_FLOOR;

// ---------------------------------------------------------------------------
// Nearby (PREV-2, docs/specs/HAZARD_NEARBY.md). Pure geometry and the confidence label, shared by the server and the device.
// ---------------------------------------------------------------------------

export const NEARBY_RADIUS_DEFAULT_M = 2000;
export const NEARBY_RADIUS_MIN_M = 100;
export const NEARBY_RADIUS_MAX_M = 10_000;
export const NEARBY_PAGE_DEFAULT = 50;
export const NEARBY_PAGE_MAX = 100;
/** The most reports the server will examine for one query. Beyond it the answer says `truncated`: it never pretends to have seen everything. */
export const NEARBY_CANDIDATE_CAP = 500;

const EARTH_RADIUS_M = 6_371_008.8;
const M_PER_DEGREE_LAT = 111_320;
const rad = (deg: number): number => (deg * Math.PI) / 180;

export interface GeoPoint {
  readonly latitude: number;
  readonly longitude: number;
}

/** Great-circle distance in metres. */
export function haversineMetres(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface BoundingBox {
  readonly minLatitude: number;
  readonly maxLatitude: number;
  /** One range normally; two when the box crosses the antimeridian. Every range is within -180..180. */
  readonly longitudeRanges: readonly (readonly [number, number])[];
}

/**
 * A box that CONTAINS the circle of `radiusM` around the centre: a cheap pre-filter for the database. It may include places outside the circle (the corners); the exact distance is checked afterwards.
 * Handles the antimeridian and the poles (where longitude degrees shrink to nothing, so the box takes every longitude).
 */
export function boundingBox(centre: GeoPoint, radiusM: number): BoundingBox {
  const dLat = radiusM / M_PER_DEGREE_LAT;
  const minLatitude = Math.max(-90, centre.latitude - dLat);
  const maxLatitude = Math.min(90, centre.latitude + dLat);
  const cos = Math.cos(rad(centre.latitude));
  const dLng = cos < 1e-6 ? 180 : radiusM / (M_PER_DEGREE_LAT * cos);
  const reachesPole = minLatitude <= -90 || maxLatitude >= 90;
  if (dLng >= 180 || reachesPole) return { minLatitude, maxLatitude, longitudeRanges: [[-180, 180]] };
  const lo = centre.longitude - dLng;
  const hi = centre.longitude + dLng;
  if (lo < -180) return { minLatitude, maxLatitude, longitudeRanges: [[-180, hi], [lo + 360, 180]] };
  if (hi > 180) return { minLatitude, maxLatitude, longitudeRanges: [[lo, 180], [-180, hi - 360]] };
  return { minLatitude, maxLatitude, longitudeRanges: [[lo, hi]] };
}

/**
 * How much weight a report has, as a LABEL and never a score. `verified`: a verified partner or an official feed said it. `confirmed`: several different people have observed it (the floor).
 * `unconfirmed`: one person has. A community report is an observation either way, and `confirmed` does not make it a fact (docs/specs/PHASE4_RESEARCH.md).
 */
export type HazardConfidence = 'verified' | 'confirmed' | 'unconfirmed';
export const hazardConfidence = (source: HazardSourceKey, confirmationCount: number): HazardConfidence =>
  source !== 'COMMUNITY' ? 'verified' : confirmationCount >= HAZARD_CONFIRMATION_FLOOR ? 'confirmed' : 'unconfirmed';
