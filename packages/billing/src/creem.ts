import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaidPlan } from './plans.js';
import type {
  BillingClient,
  BillingEvent,
  BillingEventObject,
  BillingPortalInput,
  CheckoutSessionInput,
} from './types.js';

export interface CreemBillingConfig {
  apiKey: string;
  webhookSecret?: string;
  products: Partial<Record<PaidPlan, string>>;
  /** Use https://test-api.creem.io instead of the live API. */
  testMode?: boolean;
  /** Override for tests or a self-hosted proxy. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

interface CreemCustomer {
  id?: string;
  email?: string;
}

interface CreemObject {
  id?: string;
  object?: string;
  status?: string;
  request_id?: string;
  metadata?: Record<string, unknown> | null;
  customer?: CreemCustomer | string | null;
  product?: CreemCustomer | string | null;
  subscription?: CreemObject | string | null;
  items?: Array<{ product_id?: string }>;
  order?: { product?: string; customer?: string | null };
}

interface CreemWebhookPayload {
  id?: string;
  eventType?: string;
  object?: CreemObject;
}

function idOfCustomer(value: CreemCustomer | string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  return value.id;
}

function idOfSubscription(value: CreemObject | string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  return value.id;
}

function toMetadata(value: unknown): Record<string, string | undefined> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, string | undefined> = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = entry === undefined || entry === null ? undefined : String(entry);
  }
  return out;
}

export function createCreemBillingClient(config: CreemBillingConfig): BillingClient {
  const baseUrl =
    config.baseUrl ??
    (config.testMode ? 'https://test-api.creem.io' : 'https://api.creem.io');
  const fetchImpl = config.fetchImpl ?? fetch;

  function planFromProductId(productId: string | undefined): PaidPlan | undefined {
    if (!productId) return undefined;
    if (config.products.pro === productId) return 'pro';
    if (config.products.agency === productId) return 'agency';
    return undefined;
  }

  function productIdOf(object: CreemObject): string | undefined {
    if (typeof object.product === 'string') return object.product;
    if (object.product && typeof object.product === 'object') {
      const id = (object.product as { id?: string }).id;
      if (id) return id;
    }
    return object.items?.find((item) => item.product_id)?.product_id ?? object.order?.product;
  }

  function normalizeEvent(payload: CreemWebhookPayload): BillingEvent {
    const eventType = payload.eventType ?? 'unknown';
    const object = payload.object ?? {};
    const metadata = toMetadata(object.metadata);
    const plan = planFromProductId(productIdOf(object));
    if (!metadata.plan && plan) metadata.plan = plan;
    const projectId =
      metadata.projectId ?? metadata.project_id ?? (object.request_id || undefined);
    if (projectId) metadata.projectId = projectId;
    const customerId =
      idOfCustomer(object.customer) ?? idOfCustomer(object.order?.customer ?? null);

    if (eventType === 'checkout.completed') {
      const subscription = object.subscription && typeof object.subscription === 'object'
        ? object.subscription
        : undefined;
      return {
        type: 'checkout.session.completed',
        data: {
          object: {
            metadata,
            customer: customerId ?? null,
            subscription: idOfSubscription(object.subscription) ?? null,
            status: subscription?.status ?? 'active',
          },
        },
      };
    }

    if (eventType.startsWith('subscription.')) {
      let type = 'customer.subscription.updated';
      let status = object.status ?? 'active';
      if (eventType === 'subscription.active' || eventType === 'subscription.paid') {
        status = 'active';
      } else if (eventType === 'subscription.canceled' || eventType === 'subscription.expired') {
        type = 'customer.subscription.deleted';
        status = eventType === 'subscription.canceled' ? 'canceled' : 'expired';
      } else if (eventType === 'subscription.scheduled_cancel') {
        status = 'active';
      } else if (eventType === 'subscription.paused') {
        status = 'paused';
      } else if (eventType === 'subscription.past_due') {
        status = 'past_due';
      } else if (eventType === 'subscription.unpaid') {
        status = 'unpaid';
      }
      return {
        type,
        data: {
          object: {
            metadata,
            customer: customerId ?? null,
            subscription: object.id ?? null,
            id: object.id,
            status,
          },
        },
      };
    }

    return {
      type: eventType,
      data: {
        object: {
          metadata,
          customer: customerId ?? null,
          subscription: object.id ?? null,
          id: object.id,
          status: object.status,
        },
      },
    };
  }

  async function apiRequest<T>(path: string, init: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      'x-api-key': config.apiKey,
      'user-agent': 'AccessPatch billing (+https://github.com/jonkos/accesspatch)',
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    };
    if (init.body) headers['content-type'] = 'application/json';

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, { ...init, headers });
    } catch (err) {
      throw new Error(
        `Could not reach Creem: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const text = await response.text().catch(() => '');
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    if (!response.ok) {
      const message =
        body && typeof body === 'object'
          ? String(
              (body as Record<string, unknown>).message ??
                (body as Record<string, unknown>).error ??
                '',
            )
          : text;
      throw new Error(
        `Creem request failed (${response.status})${message ? `: ${message.slice(0, 200)}` : ''}`,
      );
    }
    return (body ?? {}) as T;
  }

  return {
    provider: 'creem',

    async createCheckoutSession(input: CheckoutSessionInput) {
      const productId = config.products[input.plan];
      if (!productId) throw new Error(`No Creem product configured for the ${input.plan} plan`);
      const result = await apiRequest<{ checkout_url?: string }>('/v1/checkouts', {
        method: 'POST',
        body: JSON.stringify({
          product_id: productId,
          request_id: input.projectId,
          success_url: input.successUrl,
          metadata: { projectId: input.projectId, plan: input.plan },
        }),
      });
      if (!result.checkout_url) throw new Error('Creem did not return a checkout URL');
      return { url: result.checkout_url };
    },

    async createBillingPortalSession(input: BillingPortalInput) {
      const result = await apiRequest<{ customer_portal_link?: string }>(
        '/v1/customers/billing',
        {
          method: 'POST',
          body: JSON.stringify({ customer_id: input.customerId }),
        },
      );
      if (!result.customer_portal_link) {
        throw new Error('Creem did not return a customer portal URL');
      }
      return { url: result.customer_portal_link };
    },

    verifyWebhook(payload, signature): BillingEvent {
      if (!config.webhookSecret) {
        throw new Error('Creem webhook secret is not configured');
      }
      const body = typeof payload === 'string' ? payload : payload.toString('utf8');
      const expected = createHmac('sha256', config.webhookSecret).update(body).digest('hex');
      const provided = signature.trim().toLowerCase();
      if (
        provided.length !== expected.length ||
        !timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'))
      ) {
        throw new Error('Invalid Creem webhook signature');
      }
      return normalizeEvent(JSON.parse(body) as CreemWebhookPayload);
    },
  };
}

// Re-exported for consumers that want to build normalized test events.
export type { BillingEventObject };
