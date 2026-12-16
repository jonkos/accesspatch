import { describe, it, expect } from 'vitest';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';

async function makeApp(trustProxy: boolean | string[]) {
  return buildApp({
    repo: new InMemoryRepository(),
    token: 'secret',
    webDir: null,
    trustProxy,
    publicScan: { analyticsRateLimit: { max: 1, windowMs: 60_000 } },
  });
}

function pageview(app: Awaited<ReturnType<typeof buildApp>>, forwardedFor: string) {
  return app.inject({
    method: 'POST',
    url: '/api/public/analytics/pageview',
    payload: { path: '/' },
    remoteAddress: '10.1.0.3',
    headers: { 'x-forwarded-for': forwardedFor },
  });
}

describe('Proxy-aware rate limiting', () => {
  it('uses the forwarded client IP when one trusted proxy hop is configured', async () => {
    const app = await makeApp(['10.0.0.0/8']);
    try {
      expect((await pageview(app, '203.0.113.10')).statusCode).toBe(204);
      expect((await pageview(app, '203.0.113.10')).statusCode).toBe(429);
      expect((await pageview(app, '203.0.113.11')).statusCode).toBe(204);
    } finally {
      await app.close();
    }
  });

  it('keeps using the socket address when proxy trust is disabled', async () => {
    const app = await makeApp(false);
    try {
      expect((await pageview(app, '203.0.113.10')).statusCode).toBe(204);
      expect((await pageview(app, '203.0.113.11')).statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });
});
