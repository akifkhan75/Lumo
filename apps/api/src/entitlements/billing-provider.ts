/**
 * Where a subscription comes from. The interface is deliberately small: the server asks "what does this person hold?" and never charges anyone itself. A real provider (Stripe, an app store) is a class that implements
 * this and a webhook that writes `Subscription` rows; none exists, so nothing can be bought and `canPurchase` is false.
 */
export interface BillingSubscription { plan: string; status: string; currentPeriodEnd: Date | null; provider: string }

export interface BillingProvider {
  readonly name: string;
  /** True only when a person can really pay through this provider. The app must not show a "Subscribe" button otherwise. */
  readonly canPurchase: boolean;
  /** The provider's own view of the person's subscription, or null. Never throws into a request: a provider outage is "no subscription change", and the stored row decides. */
  currentFor(userId: string): Promise<BillingSubscription | null>;
}

/** No provider. Nothing is sold, nothing is charged, and every person is on Free unless an operator granted a plan by hand. */
export class NoBillingProvider implements BillingProvider {
  readonly name = 'none';
  readonly canPurchase = false;
  async currentFor(): Promise<BillingSubscription | null> { return null; }
}

export const BILLING_PROVIDER = 'BILLING_PROVIDER';
