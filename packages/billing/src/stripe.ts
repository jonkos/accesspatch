import Stripe from 'stripe';
import type { PaidPlan } from './plans.js';

export interface StripeBillingConfig {
  secretKey: string;
  webhookSecret?: string;
  prices: Partial<Record<PaidPlan, string>>;
}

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

export interface StripeEventObject {
  metadata?: Record<string, string | undefined>;
  customer?: string | null;
  subscription?: string | null;
  status?: string;
  id?: string;
}

export interface StripeEvent {
  type: string;
  data: { object: StripeEventObject };
}

export interface BillingClient {
  createCheckoutSession(input: CheckoutSessionInput): Promise<{ url: string }>;
  createBillingPortalSession(input: BillingPortalInput): Promise<{ url: string }>;
  verifyWebhook(payload: string | Buffer, signature: string): StripeEvent;
}

export function createStripeBillingClient(config: StripeBillingConfig): BillingClient {
  const stripe = new Stripe(config.secretKey);

  return {
    async createCheckoutSession(input) {
      const price = config.prices[input.plan];
      if (!price) throw new Error(`No Stripe price configured for the ${input.plan} plan`);

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price, quantity: 1 }],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        client_reference_id: input.projectId,
        metadata: { projectId: input.projectId, plan: input.plan },
        subscription_data: {
          metadata: { projectId: input.projectId, plan: input.plan },
        },
      });

      if (!session.url) throw new Error('Stripe did not return a checkout URL');
      return { url: session.url };
    },

    async createBillingPortalSession(input) {
      const session = await stripe.billingPortal.sessions.create({
        customer: input.customerId,
        return_url: input.returnUrl,
      });
      if (!session.url) throw new Error('Stripe did not return a billing portal URL');
      return { url: session.url };
    },

    verifyWebhook(payload, signature) {
      if (!config.webhookSecret) throw new Error('Stripe webhook secret is not configured');
      return stripe.webhooks.constructEvent(
        payload,
        signature,
        config.webhookSecret,
      ) as unknown as StripeEvent;
    },
  };
}
