import Stripe from 'stripe';
import type { PaidPlan } from './plans.js';
import type {
  BillingClient,
  BillingEvent,
  BillingPortalInput,
  CheckoutSessionInput,
  StripeEvent,
} from './types.js';

export interface StripeBillingConfig {
  secretKey: string;
  webhookSecret?: string;
  prices: Partial<Record<PaidPlan, string>>;
}

export function createStripeBillingClient(config: StripeBillingConfig): BillingClient {
  const stripe = new Stripe(config.secretKey);

  return {
    provider: 'stripe',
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

    verifyWebhook(payload, signature): BillingEvent {
      if (!config.webhookSecret) throw new Error('Stripe webhook secret is not configured');
      return stripe.webhooks.constructEvent(
        payload,
        signature,
        config.webhookSecret,
      ) as unknown as StripeEvent;
    },
  };
}
