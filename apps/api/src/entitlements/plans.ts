/**
 * Plans and what they include (PLAT-10, docs/product/MONETIZATION.md). Pure data and rules, so they can be tested without a database.
 *
 * THE RULE THIS FILE EXISTS TO KEEP: the ability to ask for help is never behind a paywall. Nothing here can switch off the manual SOS, any trigger, the emergency screen, the phone dialler, the delivery ledger, practice mode, journeys, the
 * hazard map or the first three trusted contacts. Those are not keys in `FEATURES`, so no plan can omit them, and a test pins that no key names them. What a plan buys is convenience, storage, coordination and organisation features.
 * A plan also never buys tracking someone without their knowledge: there is no such feature key at all (invariant 4, T2).
 */
export const PLAN_IDS = ['free', 'plus', 'family', 'business'] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const isPlanId = (p: unknown): p is PlanId => typeof p === 'string' && (PLAN_IDS as readonly string[]).includes(p);

/** Paid features. Each is something Lumo built (or will) beyond the free promise; a key is added only when the thing exists to gate. */
export const FEATURES = {
  unlimited_contacts: 'More than 3 trusted contacts',
  extended_history: 'Longer journey and location history',
  route_deviation: 'Moving-away-from-destination check-ins',
  cloud_evidence: 'Cloud evidence storage and retention',
  integrity_report_export: 'Evidence Integrity Report and incident export',
  proximity_awareness: 'Nearby-report awareness and route insights',
  support_navigator: 'Support Navigator',
  family_circles: 'Shared circles and a family check-in view',
  org_admin: 'Organisation management, audit logs and roles',
} as const;
export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];

/** Free includes this many trusted contacts. Never fewer. */
export const FREE_CONTACT_LIMIT = 3;

const PLUS: readonly FeatureKey[] = ['unlimited_contacts', 'extended_history', 'route_deviation', 'cloud_evidence', 'integrity_report_export', 'proximity_awareness', 'support_navigator'];

export const PLAN_FEATURES: Readonly<Record<PlanId, readonly FeatureKey[]>> = {
  free: [],
  plus: PLUS,
  family: [...PLUS, 'family_circles'],
  business: [...PLUS, 'org_admin'],
};

export const PLAN_LABELS: Readonly<Record<PlanId, string>> = { free: 'Lumo Free', plus: 'Lumo Plus', family: 'Lumo Family', business: 'Lumo Business' };

export const hasFeature = (plan: PlanId, f: FeatureKey): boolean => PLAN_FEATURES[plan].includes(f);

/** The trusted-contact ceiling for a plan: a number, or null for unlimited. */
export const contactLimit = (plan: PlanId): number | null => (hasFeature(plan, 'unlimited_contacts') ? null : FREE_CONTACT_LIMIT);

/**
 * May a person's contact list go from `current` to `next` entries? A plan only limits GROWTH: someone who already has more than the limit (the app allowed it before plans existed, or a plan lapsed) keeps every contact
 * they have, and is only refused when the list would get bigger than it is. Shrinking, and changing a contact, are always allowed. We never delete or silence a contact because of a bill.
 */
export function contactSetAllowed(plan: PlanId, current: number, next: number): boolean {
  const limit = contactLimit(plan);
  if (limit === null) return true;
  return next <= Math.max(limit, current);
}

/**
 * What a subscription means NOW. A lapsed, cancelled or unknown subscription is Free; the grace for a late payment is the provider's job to express as a later `currentPeriodEnd`. Free is always the floor, so a billing problem can only ever
 * remove convenience, never help.
 */
export function effectivePlan(sub: { plan: string; status: string; currentPeriodEnd: Date | null } | null, now: Date): PlanId {
  if (!sub || !isPlanId(sub.plan) || sub.plan === 'free') return 'free';
  if (sub.status !== 'active' && sub.status !== 'past_due') return 'free';
  if (sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() <= now.getTime()) return 'free';
  return sub.plan;
}
