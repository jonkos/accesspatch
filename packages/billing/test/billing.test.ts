import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  PLAN_LIMITS,
  createStripeBillingClient,
  isPaidPlan,
  scanLimit,
  scheduleAllowed,
  targetLimit,
} from '../src/index.js';

describe('plans', () => {
  it('exposes limits and validators', () => {
    expect(targetLimit('free')).toBe(1);
    expect(targetLimit('pro')).toBe(10);
    expect(targetLimit('agency')).toBe(100);
    expect(targetLimit('unknown')).toBe(1);
    expect(isPaidPlan('pro')).toBe(true);
    expect(isPaidPlan('free')).toBe(false);
    expect(PLAN_LIMITS.agency.targets).toBe(100);
  });

  it('exposes scan quotas and schedule permissions', () => {
    expect(scanLimit('free')).toBe(5);
    expect(scanLimit('pro')).toBe(100);
    expect(scanLimit('agency')).toBe(1000);
    expect(scanLimit('unknown')).toBe(5);
    expect(scheduleAllowed('free', 'manual')).toBe(true);
    expect(scheduleAllowed('free', 'daily')).toBe(false);
    expect(scheduleAllowed('pro', 'daily')).toBe(true);
    expect(scheduleAllowed('pro', 'weekly')).toBe(true);
    expect(scheduleAllowed('agency', 'daily')).toBe(true);
  });
});

describe('Stripe billing client', () => {
  it('verifies a webhook signature and parses the event', () => {
    const secret = 'whsec_test';
    const client = createStripeBillingClient({
      secretKey: 'sk_test_123',
      webhookSecret: secret,
      prices: { pro: 'price_pro' },
    });

    const payload = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { metadata: { projectId: 'p1', plan: 'pro' } } },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = `t=${timestamp},v1=${createHmac('sha256', secret)
      .update(`${timestamp}.${payload}`)
      .digest('hex')}`;

    const event = client.verifyWebhook(payload, signature);
    expect(event.type).toBe('checkout.session.completed');
    expect(event.data.object.metadata?.projectId).toBe('p1');
  });

  it('rejects an invalid signature', () => {
    const client = createStripeBillingClient({
      secretKey: 'sk_test_123',
      webhookSecret: 'whsec_test',
      prices: {},
    });

    expect(() => client.verifyWebhook('{}', 't=1,v1=bad')).toThrow();
  });

  it('exposes billing portal creation', () => {
    const client = createStripeBillingClient({ secretKey: 'sk_test_123', prices: {} });
    expect(typeof client.createBillingPortalSession).toBe('function');
  });

  it('throws when a plan has no configured price', async () => {
    const client = createStripeBillingClient({ secretKey: 'sk_test_123', prices: {} });

    await expect(
      client.createCheckoutSession({
        projectId: 'p1',
        plan: 'pro',
        successUrl: 'http://x',
        cancelUrl: 'http://y',
      }),
    ).rejects.toThrow(/price/i);
  });
});
