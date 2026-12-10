import { Injectable } from '@nestjs/common';
import { boundingBox, haversineMetres, NEARBY_RADIUS_DEFAULT_M, NEARBY_RADIUS_MAX_M, NEARBY_RADIUS_MIN_M } from '@lumo/safety-domain';
import { PrismaService } from '../prisma/prisma.service';
import { isKind, isTier, KIND_LABELS, PLACES_DISCLAIMER, TIER_LABELS, type PlaceKind, type PlaceTier } from './tiers';

const CANDIDATE_CAP = 500;

@Injectable()
export class SafetyPlacesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Places near a point, NEAREST FIRST. The order is distance, never tier: sorting by tier would quietly tell people the first row is the one to trust. Every row carries its tier and the words for it, the
   * kind, how far, when it was last verified and where the entry came from; the list carries the disclaimer. No row says "safe".
   */
  async nearby(q: { lat: number; lng: number; radiusM?: number; kind?: string; tier?: string; limit?: number }) {
    const radiusM = Math.min(Math.max(Math.trunc(q.radiusM ?? NEARBY_RADIUS_DEFAULT_M), NEARBY_RADIUS_MIN_M), NEARBY_RADIUS_MAX_M);
    const limit = Math.min(Math.max(Math.trunc(q.limit ?? 20), 1), 50);
    const centre = { latitude: q.lat, longitude: q.lng };
    const box = boundingBox(centre, radiusM);
    const candidates = await this.prisma.safetyPlace.findMany({
      where: {
        latitude: { gte: box.minLatitude, lte: box.maxLatitude },
        OR: box.longitudeRanges.map(([lo, hi]) => ({ longitude: { gte: lo, lte: hi } })),
        ...(q.kind && isKind(q.kind) ? { kind: q.kind } : {}),
        ...(q.tier && isTier(q.tier) ? { tier: q.tier } : {}),
      },
      take: CANDIDATE_CAP + 1,
    });
    const truncated = candidates.length > CANDIDATE_CAP;
    const rows = candidates.slice(0, CANDIDATE_CAP)
      .map((p) => ({ p, d: haversineMetres(centre, { latitude: p.latitude, longitude: p.longitude }) }))
      .filter((x) => x.d <= radiusM)
      .sort((a, b) => a.d - b.d || a.p.id.localeCompare(b.p.id))
      .slice(0, limit);
    return {
      radiusM,
      truncated,
      disclaimer: PLACES_DISCLAIMER,
      places: rows.map(({ p, d }) => ({
        id: p.id,
        name: p.name,
        kind: p.kind,
        kindLabel: KIND_LABELS[p.kind as PlaceKind] ?? KIND_LABELS.other,
        coordinates: { latitude: p.latitude, longitude: p.longitude },
        distanceM: Math.round(d / 10) * 10,
        tier: p.tier,
        tierLabel: TIER_LABELS[p.tier as PlaceTier] ?? TIER_LABELS.unverified,
        verifiedAt: p.verifiedAt ? p.verifiedAt.toISOString() : null,
        source: p.source,
      })),
    };
  }
}
