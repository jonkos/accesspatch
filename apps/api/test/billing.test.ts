import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import type {
  BillingClient,
  BillingPortalInput,
  CheckoutSessionInput,
  StripeEvent,
  StripeEventObject,
} from '@accesspatch/billing';
import { buildApp } from '../src/app.js';

class FakeBilling implements BillingClient {
  lastCheckout: CheckoutSessionInput | null = null;
  lastPortal: BillingPortalInput | null = null;
  event: StripeEvent | null = null;

  async createCheckoutSession(input: CheckoutSessionInput) {
    this.lastCheckout = input;
    return { url: 'https://checkout.stripe.test/session' };
  }

  async createBillingPortalSession(input: BillingPortalInput) {
    this.lastPortal = input;
    return { url: 'https://billing.stripe.test/portal' };
  }

  verifyWebhook(): StripeEvent {
    if (!this.event) throw new Error('no event configured');
    return this.event;
  }

  setEvent(type: string, object: StripeEventObject) {
    this.event = { type, data: { object } };
  }
}

describe('Plans and billing', () => {
  let app: FastifyInstance;
  let repo: InMemoryRepository;
  const billing = new FakeBilling();
  const auth = { authorization: 'Bearer secret' };

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'secret',
      webDir: null,
      billingClient: billing,
      publicUrl: 'https://app.example.com',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('enforces the free plan target limit and upgrades after checkout webhook', async () => {
    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: auth,
      payload: { name: 'Acme' },
    });
    const project = projectRes.json();
    expect(project.plan).toBe('free');

    const first = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: auth,
      payload: { name: 'One', url: 'https://example.com' },
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: auth,
      payload: { name: 'Two', url: 'https://example.org' },
    });
    expect(second.statusCode).toBe(403);

    const checkout = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/checkout`,
      headers: auth,
      payload: { plan: 'pro' },
    });
    expect(checkout.statusCode).toBe(200);
    expect(checkout.json().url).toContain('checkout.stripe.test');
    expect(billing.lastCheckout?.successUrl).toBe('https://app.example.com/?checkout=success');

    billing.setEvent('checkout.session.completed', {
      metadata: { projectId: project.id, plan: 'pro' },
      customer: 'cus_1',
      subscription: 'sub_1',
    });

    const webhook = await app.inject({
      method: 'POST',
      url: '/api/stripe/webhook',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=1,v1=x',
      },
      payload: '{}',
    });
    expect(webhook.statusCode).toBe(200);

    const upgraded = (await repo.getProject(project.id))!;
    expect(upgraded.plan).toBe('pro');
    expect(upgraded.stripeSubscriptionId).toBe('sub_1');
    const upgradeEvents = await repo.listAuditEvents(project.id);
    expect(
      upgradeEvents.some(
        (event) =>
          event.action === 'plan.changed' &&
          event.actorType === 'system' &&
          event.metadata?.from === 'free' &&
          event.metadata?.to === 'pro',
      ),
    ).toBe(true);

    const portal = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/billing-portal`,
      headers: auth,
    });
    expect(portal.statusCode).toBe(200);
    expect(portal.json().url).toContain('billing.stripe.test');
    expect(billing.lastPortal?.customerId).toBe('cus_1');

    const third = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: auth,
      payload: { name: 'Two', url: 'https://example.org' },
    });
    expect(third.statusCode).toBe(201);
  });

  it('returns 400 for a billing portal without a Stripe customer', async () => {
    const project = await repo.createProject('NoCustomer');
    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/billing-portal`,
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
  });

  it('restricts schedules and enforces the daily scan quota by plan', async () => {
    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: auth,
      payload: { name: 'Limits' },
    });
    const project = projectRes.json();

    const daily = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: auth,
      payload: { name: 'Daily', url: 'https://example.com', schedule: 'daily' },
    });
    expect(daily.statusCode).toBe(403);

    const manualRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: auth,
      payload: { name: 'Manual', url: 'https://example.com' },
    });
    expect(manualRes.statusCode).toBe(201);
    const target = manualRes.json();

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/targets/${target.id}`,
      headers: auth,
      payload: { schedule: 'daily' },
    });
    expect(patch.statusCode).toBe(403);

    for (let i = 0; i < 5; i += 1) await repo.createScan(target.id);
    const scan = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/scan`,
      headers: auth,
    });
    expect(scan.statusCode).toBe(429);

    await repo.updateProject(project.id, { plan: 'pro' });
    const dailyAfterUpgrade = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: auth,
      payload: { name: 'Daily', url: 'https://example.com', schedule: 'daily' },
    });
    expect(dailyAfterUpgrade.statusCode).toBe(201);
  });

  it('downgrades to free when the subscription is deleted', async () => {
    const project = await repo.createProject('Downgrade');
    await repo.updateProject(project.id, { plan: 'agency', stripeSubscriptionId: 'sub_9' });

    billing.setEvent('customer.subscription.deleted', {
      metadata: { projectId: project.id },
      id: 'sub_9',
      status: 'canceled',
    });

    const webhook = await app.inject({
      method: 'POST',
      url: '/api/stripe/webhook',
      headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=x' },
      payload: '{}',
    });
    expect(webhook.statusCode).toBe(200);
    expect((await repo.getProject(project.id))?.plan).toBe('free');
    const events = await repo.listAuditEvents(project.id);
    expect(
      events.some(
        (event) =>
          event.action === 'plan.changed' &&
          event.metadata?.from === 'agency' &&
          event.metadata?.to === 'free',
      ),
    ).toBe(true);
  });
});
