/**
 * Pure map geometry and constants for the Android map (MapLibre, drawn on OpenFreeMap tiles). No native code, no clock.
 */
import type { Fix } from './locationFormat';

/** OpenFreeMap's "positron": a quiet light basemap, so Lumo's own marker is the loudest thing on it. A public instance with no key (https://openfreemap.org); see docs/gtm/BRANDING.md and KI-61 for what it means for privacy. */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

/** What the tile provider asks for (its own tile metadata): OpenFreeMap, OpenMapTiles, and OpenStreetMap's data. Always visible on the map. */
export const MAP_ATTRIBUTION = '© OpenStreetMap contributors · OpenMapTiles · OpenFreeMap';

/** [longitude, latitude]: MapLibre's order, the opposite of the rest of the app. */
export const WORLD_CENTER: [number, number] = [0, 20];
export const WORLD_ZOOM = 1;

const MAX_ZOOM = 18;
const MIN_ZOOM = 3;
/** Metres per pixel of a 512-point world at zoom 0, at the equator (the Web Mercator constant). */
const METRES_PER_PIXEL_Z0 = 156_543.03392;

/** [longitude, latitude] of a fix. */
export const lngLat = (fix: Pick<Fix, 'latitude' | 'longitude'>): [number, number] => [fix.longitude, fix.latitude];

/**
 * A zoom that shows roughly eight times the fix's own error radius across a phone-width map, never tighter than a street (18) and never so wide the position means nothing (3).
 * A fix with a 15 m error is shown at street level; one with a 3 km error is shown as a neighbourhood, so the circle is never bigger than the screen.
 */
export function zoomForAccuracy(accuracyM: number, latitude: number): number {
  const acc = Number.isFinite(accuracyM) && accuracyM > 0 ? accuracyM : 50;
  const lat = Math.min(85, Math.max(-85, latitude));
  const widthMetres = acc * 8;
  const zoom = Math.log2((METRES_PER_PIXEL_Z0 * Math.cos((lat * Math.PI) / 180) * 360) / widthMetres);
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 10) / 10));
}

const EARTH_RADIUS_M = 6_371_008.8;

/** A circle of `radiusM` metres around a point as a GeoJSON polygon (the accuracy circle). `steps` points; the ring is closed. */
export function circlePolygon(center: { latitude: number; longitude: number }, radiusM: number, steps = 64): GeoJSON.Feature<GeoJSON.Polygon> {
  const lat = (center.latitude * Math.PI) / 180;
  const lng = (center.longitude * Math.PI) / 180;
  const d = Math.max(0, radiusM) / EARTH_RADIUS_M;
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const bearing = (2 * Math.PI * i) / steps;
    const lat2 = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(bearing));
    const lng2 = lng + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(lat2));
    ring.push([(((lng2 * 180) / Math.PI + 540) % 360) - 180, (lat2 * 180) / Math.PI]);
  }
  ring.push(ring[0]);
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

/** The position as a GeoJSON point. */
export const pointFeature = (fix: Pick<Fix, 'latitude' | 'longitude'>): GeoJSON.Feature<GeoJSON.Point> => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: lngLat(fix) } });

/**
 * Community reports as map points. The style carries the confidence LABEL (never a score): a report only one person made is a hollow ring, one others confirmed or a verified source is a filled dot.
 * A community report is never an authoritative safety claim (Phase 4 exit), so these are drawn small and the map says "unverified" in words.
 */
export const hazardFeatures = (reports: ReadonlyArray<{ id: string; type: string; confidence: string; coordinates: { latitude: number; longitude: number } }>): GeoJSON.FeatureCollection<GeoJSON.Point> => ({
  type: 'FeatureCollection',
  features: reports.map((r) => ({
    type: 'Feature',
    properties: { id: r.id, type: r.type, solid: r.confidence === 'unconfirmed' ? 0 : 1 },
    geometry: { type: 'Point', coordinates: lngLat(r.coordinates) },
  })),
});
