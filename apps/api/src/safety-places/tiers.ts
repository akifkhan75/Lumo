/**
 * Verification tiers for safety places (PREV-4). The tier is a statement about WHO vouches for the entry, never about how safe the place is: a police station listed by an official directory is "official", and still
 * may be closed. The words below are what a person reads; the order is for sorting a tie, never for hiding anything.
 */
export const PLACE_TIERS = ['official', 'partner', 'community', 'unverified'] as const;
export type PlaceTier = (typeof PLACE_TIERS)[number];
export const PLACE_KINDS = ['police', 'hospital', 'pharmacy', 'shelter', 'other'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const TIER_LABELS: Record<PlaceTier, string> = {
  official: 'Listed by an official source',
  partner: 'Verified by a Lumo partner',
  community: 'Added by the community',
  unverified: 'Not verified',
};
export const KIND_LABELS: Record<PlaceKind, string> = { police: 'Police station', hospital: 'Hospital or clinic', pharmacy: 'Pharmacy', shelter: 'Shelter', other: 'Other place' };

/** Said with every list of places: listing is not a promise. */
export const PLACES_DISCLAIMER = 'Listed places may be closed, moved or unable to help. Lumo has not checked that any of them is open or safe. In an emergency, call your local emergency number.';

export const isTier = (t: unknown): t is PlaceTier => typeof t === 'string' && (PLACE_TIERS as readonly string[]).includes(t);
export const isKind = (k: unknown): k is PlaceKind => typeof k === 'string' && (PLACE_KINDS as readonly string[]).includes(k);

/** What a row must carry for its tier. Official and partner entries need a date someone checked it and a source; a bare coordinate cannot claim authority. */
export function entryProblems(e: { name?: unknown; kind?: unknown; latitude?: unknown; longitude?: unknown; tier?: unknown; source?: unknown; verifiedAt?: unknown }): string[] {
  const out: string[] = [];
  if (typeof e.name !== 'string' || e.name.trim().length < 2 || e.name.length > 120) out.push('name must be 2 to 120 characters');
  if (!isKind(e.kind)) out.push(`kind must be one of ${PLACE_KINDS.join(', ')}`);
  if (typeof e.latitude !== 'number' || !(e.latitude >= -90 && e.latitude <= 90)) out.push('latitude must be -90 to 90');
  if (typeof e.longitude !== 'number' || !(e.longitude >= -180 && e.longitude <= 180)) out.push('longitude must be -180 to 180');
  if (!isTier(e.tier)) out.push(`tier must be one of ${PLACE_TIERS.join(', ')}`);
  if (typeof e.source !== 'string' || e.source.trim().length < 3) out.push('source is required (where this entry came from)');
  if ((e.tier === 'official' || e.tier === 'partner') && !(typeof e.verifiedAt === 'string' && !Number.isNaN(Date.parse(e.verifiedAt)))) out.push('official and partner entries need verifiedAt (an ISO date)');
  return out;
}
