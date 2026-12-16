import type { PaidPlan } from './plans.js';

export interface CheckoutSessionInput {
  projectId: string;
  plan: PaidPlan;
  successUrl: string;
  cancelUrl: string;
}

export interface BillingPortalInput {
  customerId: string;
  returnUrl: string;
}

/** Provider-neutral event shape consumed by the API billing webhook handler. */
export interface BillingEventObject {
  metadata?: Record<string, string | undefined>;
  customer?: string | null;
  subscription?: string | null;
  status?: string;
  id?: string;
}

export interface BillingEvent {
  type: string;
  data: { object: BillingEventObject };
}

/** Backwards-compatible aliases for Stripe-shaped event handling. */
export type StripeEventObject = BillingEventObject;
export type StripeEvent = BillingEvent;

export type BillingProvider = 'stripe' | 'creem';

export interface BillingClient {
  provider?: BillingProvider;
  createCheckoutSession(input: CheckoutSessionInput): Promise<{ url: string }>;
  createBillingPortalSession(input: BillingPortalInput): Promise<{ url: string }>;
  verifyWebhook(payload: string | Buffer, signature: string): BillingEvent;
}
