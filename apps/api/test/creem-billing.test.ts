import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { createCreemBillingClient } from '@accesspatch/billing';
import { buildApp } from '../src/app.js';

const webhookSecret = 'whsec_creem_test';
const auth = { authorization: 'Bearer secret' };

describe('Creem billing flow', () => {
  let app: FastifyInstance;
  let repo: InMemoryRepository;

  beforeAll(async () => {
    repo = new InMemoryRepository();
    const billingClient = createCreemBillingClient({
      apiKey: 'creem_test_key',
      webhookSecret,
      products: { pro: 'prod_pro', agency: 'prod_agency' },
      testMode: true,
      fetchImpl: (async (input: string | URL | Request) => {
        const url = String(input);
        const body = url.endsWith('/v1/checkouts')
          ? { checkout_url: 'https://checkout.creem.test/ch_1' }
          : { customer_portal_link: 'https://portal.creem.test/1' };
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as unknown as typeof fetch,
    });
    app = await buildApp({
      repo,
      token: 'secret',
      webDir: null,
      billingClient,
      publicUrl: 'https://app.example.com',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  function signedEvent(event: unknown): { payload: string; signature: string } {
    const payload = JSON.stringify(event);
    return {
      payload,
      signature: createHmac('sha256', webhookSecret).update(payload).digest('hex'),
    };
  }

  it('creates a checkout, upgrades via a signed webhook, opens the portal and downgrades', async () => {
    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: auth,
      payload: { name: 'Creem project' },
    });
    const project = projectRes.json();

    const checkout = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/checkout`,
      headers: auth,
      payload: { plan: 'pro' },
    });
    expect(checkout.statusCode).toBe(200);
    expect(checkout.json()).toEqual({ url: 'https://checkout.creem.test/ch_1' });

    const completed = signedEvent({
      id: 'evt_1',
      eventType: 'checkout.completed',
      object: {
        id: 'ch_1',
        metadata: { projectId: project.id, plan: 'pro' },
        product: { id: 'prod_pro' },
        customer: { id: 'cust_1' },
        subscription: { id: 'sub_1', status: 'active' },
      },
    });
    const webhook = await app.inject({
      method: 'POST',
      url: '/api/creem/webhook',
      headers: {
        'content-type': 'application/json',
        'creem-signature': completed.signature,
      },
      payload: completed.payload,
    });
    expect(webhook.statusCode).toBe(200);
    let updated = (await repo.getProject(project.id))!;
    expect(updated.plan).toBe('pro');
    expect(updated.stripeCustomerId).toBe('cust_1');
    expect(updated.stripeSubscriptionId).toBe('sub_1');

    const portal = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/billing-portal`,
      headers: auth,
    });
    expect(portal.statusCode).toBe(200);
    expect(portal.json()).toEqual({ url: 'https://portal.creem.test/1' });

    const canceled = signedEvent({
      id: 'evt_2',
      eventType: 'subscription.canceled',
      object: {
        id: 'sub_1',
        status: 'canceled',
        product: { id: 'prod_pro' },
        customer: { id: 'cust_1' },
      },
    });
    const canceledRes = await app.inject({
      method: 'POST',
      url: '/api/creem/webhook',
      headers: {
        'content-type': 'application/json',
        'creem-signature': canceled.signature,
      },
      payload: canceled.payload,
    });
    expect(canceledRes.statusCode).toBe(200);
    updated = (await repo.getProject(project.id))!;
    expect(updated.plan).toBe('free');
    const audit = await repo.listAuditEvents(project.id);
    expect(
      audit.some(
        (event) =>
          event.action === 'plan.changed' &&
          event.metadata?.source === 'creem' &&
          event.metadata?.to === 'free',
      ),
    ).toBe(true);
  });

  it('rejects an invalid Creem signature', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/creem/webhook',
      headers: { 'content-type': 'application/json', 'creem-signature': 'bad' },
      payload: '{}',
    });
    expect(res.statusCode).toBe(401);
  });
});
