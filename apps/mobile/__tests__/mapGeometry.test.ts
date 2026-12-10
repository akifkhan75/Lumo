import { MAP_ATTRIBUTION, MAP_STYLE_URL, circlePolygon, lngLat, pointFeature, zoomForAccuracy } from '../services/mapGeometry';

const haversine = (a: [number, number], b: [number, number]) => {
  const R = 6371008.8; const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[1] - a[1]); const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

describe('map geometry', () => {
  it('uses OpenFreeMap over https, and names what the tile data asks to be credited', () => {
    expect(MAP_STYLE_URL).toBe('https://tiles.openfreemap.org/styles/positron');
    for (const credit of ['OpenStreetMap', 'OpenMapTiles', 'OpenFreeMap']) expect(MAP_ATTRIBUTION).toContain(credit);
  });
  it('puts longitude first, as MapLibre wants', () => {
    expect(lngLat({ latitude: 33.68, longitude: 73.05 })).toEqual([73.05, 33.68]);
    expect(pointFeature({ latitude: 1, longitude: 2 }).geometry.coordinates).toEqual([2, 1]);
  });
  describe('zoomForAccuracy', () => {
    it('shows a precise fix at street level and a rough one wider, and never tighter than 18 or wider than 3', () => {
      expect(zoomForAccuracy(5, 0)).toBe(18);
      const precise = zoomForAccuracy(15, 33.7);
      const rough = zoomForAccuracy(3000, 33.7);
      expect(precise).toBeGreaterThan(rough);
      expect(rough).toBeGreaterThanOrEqual(3);
      expect(zoomForAccuracy(1e9, 0)).toBe(3);
    });
    it('is a plausible street-level zoom for a 15 m fix', () => {
      const z = zoomForAccuracy(15, 33.7);
      expect(z).toBeGreaterThan(14); expect(z).toBeLessThanOrEqual(18);
    });
    it('does not blow up on an unknown or silly accuracy, or a latitude past the poles', () => {
      for (const a of [Number.NaN, 0, -5, Infinity]) expect(Number.isFinite(zoomForAccuracy(a, 10))).toBe(true);
      expect(Number.isFinite(zoomForAccuracy(20, 90))).toBe(true);
      expect(Number.isFinite(zoomForAccuracy(20, -90))).toBe(true);
    });
  });
  describe('circlePolygon (the accuracy circle)', () => {
    const c = { latitude: 33.6844, longitude: 73.0479 };
    it('is a closed ring whose every point is the requested distance from the centre', () => {
      const f = circlePolygon(c, 250, 48);
      const ring = f.geometry.coordinates[0];
      expect(ring).toHaveLength(49);
      expect(ring[0]).toEqual(ring[48]);
      for (const p of ring) expect(haversine([c.longitude, c.latitude], p as [number, number])).toBeCloseTo(250, -1);
    });
    it('keeps longitudes inside -180..180 across the antimeridian', () => {
      const ring = circlePolygon({ latitude: 0, longitude: 179.9995 }, 500).geometry.coordinates[0];
      for (const [lng] of ring) { expect(lng).toBeLessThanOrEqual(180); expect(lng).toBeGreaterThanOrEqual(-180); }
    });
    it('a zero or negative radius is a point, not a crash', () => {
      const ring = circlePolygon(c, -10, 8).geometry.coordinates[0];
      for (const p of ring) expect(haversine([c.longitude, c.latitude], p as [number, number])).toBeLessThan(0.01);
    });
  });
});
