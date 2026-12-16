import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { createCreemBillingClient } from '../src/index.js';

describe('Creem billing client', () => {
  it('creates a checkout with project metadata and returns its URL', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response(JSON.stringify({ checkout_url: 'https://checkout.creem.test/ch_1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const client = createCreemBillingClient({
      apiKey: 'creem_test_key',
      products: { pro: 'prod_pro', agency: 'prod_agency' },
      testMode: true,
      fetchImpl,
    });
    const result = await client.createCheckoutSession({
      projectId: 'project-1',
      plan: 'pro',
      successUrl: 'https://app.test/?checkout=success',
      cancelUrl: 'https://app.test/?checkout=cancel',
    });

    expect(result.url).toBe('https://checkout.creem.test/ch_1');
    expect(capturedUrl).toBe('https://test-api.creem.io/v1/checkouts');
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('creem_test_key');
    const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      product_id: 'prod_pro',
      request_id: 'project-1',
      success_url: 'https://app.test/?checkout=success',
      metadata: { projectId: 'project-1', plan: 'pro' },
    });
  });

  it('creates a customer portal link', async () => {
    let capturedUrl = '';
    let capturedBody = '';
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ customer_portal_link: 'https://portal.creem.test/1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const client = createCreemBillingClient({
      apiKey: 'creem_test_key',
      products: {},
      fetchImpl,
    });
    const result = await client.createBillingPortalSession({
      customerId: 'cust_1',
      returnUrl: 'https://app.test/',
    });
    expect(result.url).toBe('https://portal.creem.test/1');
    expect(capturedUrl).toBe('https://api.creem.io/v1/customers/billing');
    expect(JSON.parse(capturedBody)).toEqual({ customer_id: 'cust_1' });
  });

  it('verifies signatures and normalizes checkout and subscription events', () => {
    const secret = 'whsec_creem';
    const client = createCreemBillingClient({
      apiKey: 'creem_test_key',
      webhookSecret: secret,
      products: { pro: 'prod_pro', agency: 'prod_agency' },
    });
    const sign = (payload: string) =>
      createHmac('sha256', secret).update(payload).digest('hex');

    const checkoutPayload = JSON.stringify({
      id: 'evt_1',
      eventType: 'checkout.completed',
      object: {
        id: 'ch_1',
        metadata: { projectId: 'p_1' },
        product: { id: 'prod_pro' },
        customer: { id: 'cust_1' },
        subscription: { id: 'sub_1', status: 'active' },
      },
    });
    const checkout = client.verifyWebhook(checkoutPayload, sign(checkoutPayload));
    expect(checkout.type).toBe('checkout.session.completed');
    expect(checkout.data.object).toMatchObject({
      metadata: { projectId: 'p_1', plan: 'pro' },
      customer: 'cust_1',
      subscription: 'sub_1',
      status: 'active',
    });

    const canceledPayload = JSON.stringify({
      id: 'evt_2',
      eventType: 'subscription.canceled',
      object: {
        id: 'sub_1',
        status: 'canceled',
        product: { id: 'prod_agency' },
        customer: { id: 'cust_1' },
      },
    });
    const canceled = client.verifyWebhook(canceledPayload, sign(canceledPayload));
    expect(canceled.type).toBe('customer.subscription.deleted');
    expect(canceled.data.object).toMatchObject({
      metadata: { plan: 'agency' },
      customer: 'cust_1',
      subscription: 'sub_1',
      id: 'sub_1',
      status: 'canceled',
    });

    const paidPayload = JSON.stringify({
      eventType: 'subscription.paid',
      object: {
        id: 'sub_1',
        status: 'active',
        product: { id: 'prod_pro' },
        customer: { id: 'cust_1' },
      },
    });
    const paid = client.verifyWebhook(paidPayload, sign(paidPayload));
    expect(paid.type).toBe('customer.subscription.updated');
    expect(paid.data.object).toMatchObject({ status: 'active', subscription: 'sub_1' });
  });

  it('rejects an invalid signature and missing product configuration', async () => {
    const client = createCreemBillingClient({
      apiKey: 'creem_test_key',
      webhookSecret: 'whsec_creem',
      products: {},
    });
    expect(() => client.verifyWebhook('{}', 'bad')).toThrow(/signature/i);
    await expect(
      client.createCheckoutSession({
        projectId: 'p1',
        plan: 'pro',
        successUrl: 'https://app.test/?checkout=success',
        cancelUrl: 'https://app.test/?checkout=cancel',
      }),
    ).rejects.toThrow(/product/i);
  });
});
