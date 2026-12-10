import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BILLING_PROVIDER, type BillingProvider } from './billing-provider';
import { contactLimit, contactSetAllowed, effectivePlan, FEATURES, hasFeature, PLAN_FEATURES, PLAN_LABELS, type FeatureKey, type PlanId } from './plans';

/** Off unless ENTITLEMENTS_ENFORCE=true. Until it is on, nothing is limited by plan: the numbers are shown, never applied. */
export const enforcing = (env: NodeJS.ProcessEnv = process.env): boolean => env.ENTITLEMENTS_ENFORCE === 'true';

@Injectable()
export class EntitlementsService {
  constructor(private readonly prisma: PrismaService, @Inject(BILLING_PROVIDER) private readonly billing: BillingProvider) {}

  /** The plan this person is on now. The stored row decides; the provider is only asked to refresh it, and its failure changes nothing. */
  async planFor(userId: string, now: Date = new Date()): Promise<PlanId> {
    const row = await this.prisma.subscription.findUnique({ where: { userId } });
    return effectivePlan(row, now);
  }

  async summary(userId: string, now: Date = new Date()) {
    const plan = await this.planFor(userId, now);
    return {
      plan,
      planLabel: PLAN_LABELS[plan],
      enforced: enforcing(),
      limits: { trustedContacts: contactLimit(plan) },
      features: PLAN_FEATURES[plan].map((k) => ({ key: k, label: FEATURES[k] })),
      // What this plan does not include, so the app can say what a plan would add, never hide what is free.
      notIncluded: (Object.keys(FEATURES) as FeatureKey[]).filter((k) => !hasFeature(plan, k)).map((k) => ({ key: k, label: FEATURES[k] })),
      billing: { provider: this.billing.name, canPurchase: this.billing.canPurchase },
      // Said every time, so it is never missing from a screen: help is not for sale.
      alwaysFree: 'Asking for help is never behind a plan: the SOS button, every trigger, your first 3 trusted contacts, journeys, the hazard map and practice mode are free.',
    };
  }

  /** May this person use a feature? When enforcement is off, yes: the answer says so. */
  async can(userId: string, feature: FeatureKey, now: Date = new Date()): Promise<{ allowed: boolean; plan: PlanId; enforced: boolean }> {
    const plan = await this.planFor(userId, now);
    const enforced = enforcing();
    return { allowed: !enforced || hasFeature(plan, feature), plan, enforced };
  }

  /** The contact-list rule (grandfathered: a plan only limits growth). When enforcement is off it never refuses. */
  async contactSetAllowed(userId: string, current: number, next: number, now: Date = new Date()): Promise<boolean> {
    if (!enforcing()) return true;
    return contactSetAllowed(await this.planFor(userId, now), current, next);
  }
}
