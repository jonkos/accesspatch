import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';
import type { MailMessage } from '../src/mailer.js';
import {
  fetchPublicHtml,
  InvalidScanUrlError,
  isPrivateAddress,
  validateScanUrl,
} from '../src/public-scan.js';

describe('Public scan URL safety', () => {
  it('classifies private and special-use addresses', () => {
    for (const address of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.5.4',
      '192.168.1.10',
      '169.254.169.254',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      'fe80::1',
      'fd00::1',
      '::ffff:127.0.0.1',
    ]) {
      expect(isPrivateAddress(address)).toBe(true);
    }
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('2606:4700:4700::1111')).toBe(false);
  });

  it('rejects non-HTTP, credentialed and localhost URLs', async () => {
    await expect(validateScanUrl('file:///etc/passwd')).rejects.toBeInstanceOf(InvalidScanUrlError);
    await expect(validateScanUrl('ftp://example.com/file')).rejects.toBeInstanceOf(
      InvalidScanUrlError,
    );
    await expect(validateScanUrl('https://user:pass@example.com')).rejects.toBeInstanceOf(
      InvalidScanUrlError,
    );
    await expect(validateScanUrl('http://localhost:8080')).rejects.toBeInstanceOf(
      InvalidScanUrlError,
    );
    await expect(validateScanUrl('http://127.0.0.1/')).rejects.toBeInstanceOf(InvalidScanUrlError);
    await expect(validateScanUrl('http://[::1]/')).rejects.toBeInstanceOf(InvalidScanUrlError);
    await expect(validateScanUrl('https://example.com:8443/')).rejects.toBeInstanceOf(
      InvalidScanUrlError,
    );
  });

  it('blocks redirects to private addresses', async () => {
    const fetchImpl = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1/secret' },
      })) as unknown as typeof fetch;
    await expect(
      fetchPublicHtml('https://8.8.8.8/', { fetchImpl, allowPrivate: false }),
    ).rejects.toBeInstanceOf(InvalidScanUrlError);
  });
});

describe('Public scan endpoint', () => {
  let app: FastifyInstance;
  let server: Server;
  let pageUrl: string;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === '/text') {
        response.writeHead(200, { 'content-type': 'text/plain' });
        response.end('not html');
        return;
      }
      if (request.url === '/missing') {
        response.writeHead(404, { 'content-type': 'text/html' });
        response.end('<h1>Not found</h1>');
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(
        '<!doctype html><html lang="en"><head><title>Public scan</title><meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no"></head><body><a href="#main">Skip to main content</a><main id="main"><h1>Hello</h1><img src="a.png"><input type="image" src="go.png" name="go"></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test server address');
    pageUrl = `http://127.0.0.1:${address.port}/`;

    app = await buildApp({
      repo: new InMemoryRepository(),
      token: 'admin-token',
      webDir: null,
      publicUrl: 'https://accesspatch.test',
      leadNotificationEmails: ['owner@example.com'],
      mailer: {
        send: async (message) => {
          sent.push(message);
        },
      },
      publicScan: { allowPrivateUrls: true, rateLimit: { max: 20 } },
    });
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('scans a page without auth and returns a summary', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/public/scan',
      payload: { url: pageUrl },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.url).toBe(pageUrl);
    expect(body.totalIssues).toBeGreaterThanOrEqual(3);
    expect(body.fixableIssues).toBeGreaterThanOrEqual(3);
    expect(body.bySeverity.critical).toBeGreaterThanOrEqual(2);
    const ruleIds = body.issues.map((issue: { ruleId: string }) => issue.ruleId);
    expect(ruleIds).toEqual(
      expect.arrayContaining(['image-alt', 'input-image-alt', 'meta-viewport']),
    );
    expect(body.fixes).toEqual(
      expect.arrayContaining(['image-alt', 'input-image-alt', 'meta-viewport']),
    );
    expect(body.truncated).toBe(false);
    expect(body.scannedAt).toBeTruthy();
    expect(body.shareToken).toMatch(/^[a-f0-9]{48}$/);
  });

  it('shares a scan result, captures leads, records page views and reports analytics', async () => {
    const scanRes = await app.inject({
      method: 'POST',
      url: '/api/public/scan',
      payload: { url: pageUrl },
    });
    expect(scanRes.statusCode).toBe(200);
    const shareToken = scanRes.json().shareToken as string;

    const shared = await app.inject({
      method: 'GET',
      url: `/api/public/scan/${shareToken}`,
    });
    expect(shared.statusCode).toBe(200);
    expect(shared.json()).toMatchObject({
      url: pageUrl,
      shareToken,
      totalIssues: scanRes.json().totalIssues,
    });
    const missing = await app.inject({
      method: 'GET',
      url: '/api/public/scan/does-not-exist',
    });
    expect(missing.statusCode).toBe(404);

    const lead = await app.inject({
      method: 'POST',
      url: `/api/public/scan/${shareToken}/email`,
      payload: { email: 'Lead@Example.com' },
    });
    expect(lead.statusCode).toBe(200);
    expect(lead.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('owner@example.com');
    expect(sent[0].text).toContain('lead@example.com');
    expect(sent[0].text).toContain(`${pageUrl}`);
    const badLead = await app.inject({
      method: 'POST',
      url: `/api/public/scan/${shareToken}/email`,
      payload: { email: 'not-an-email' },
    });
    expect(badLead.statusCode).toBe(400);
    const missingLead = await app.inject({
      method: 'POST',
      url: '/api/public/scan/does-not-exist/email',
      payload: { email: 'lead@example.com' },
    });
    expect(missingLead.statusCode).toBe(404);

    const pageview = await app.inject({
      method: 'POST',
      url: '/api/public/analytics/pageview',
      payload: { path: '/free-accessibility-checker.html', referrer: 'https://search.example/' },
    });
    expect(pageview.statusCode).toBe(204);
    const invalidPageview = await app.inject({
      method: 'POST',
      url: '/api/public/analytics/pageview',
      payload: { path: 'no-leading-slash' },
    });
    expect(invalidPageview.statusCode).toBe(400);

    const unauth = await app.inject({ method: 'GET', url: '/api/admin/analytics' });
    expect(unauth.statusCode).toBe(401);
    const stats = await app.inject({
      method: 'GET',
      url: '/api/admin/analytics?days=7',
      headers: { authorization: 'Bearer admin-token' },
    });
    expect(stats.statusCode).toBe(200);
    const summary = stats.json();
    expect(summary.days).toBe(7);
    expect(summary.totals.scans).toBeGreaterThanOrEqual(2);
    expect(summary.totals.pageviews).toBeGreaterThanOrEqual(1);
    expect(summary.totals.leads).toBeGreaterThanOrEqual(1);
    expect(summary.recentLeads[0].email).toBe('lead@example.com');
    expect(summary.topHosts.map((item: { hostname: string }) => item.hostname)).toContain(
      '127.0.0.1',
    );
    expect(summary.topPages.map((item: { path: string }) => item.path)).toContain(
      '/free-accessibility-checker.html',
    );

    const registered = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'admin-list@example.com', password: 'password123' },
    });
    expect(registered.statusCode).toBe(201);
    const users = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { authorization: 'Bearer admin-token' },
    });
    expect(users.statusCode).toBe(200);
    expect(users.json().map((user: { email: string }) => user.email)).toContain(
      'admin-list@example.com',
    );
    const usersDenied = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { authorization: `Bearer ${registered.json().token}` },
    });
    expect(usersDenied.statusCode).toBe(403);

    const csv = await app.inject({
      method: 'GET',
      url: '/api/admin/leads.csv',
      headers: { authorization: 'Bearer admin-token' },
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('accesspatch-leads.csv');
    expect(csv.body).toContain('lead_email');
    expect(csv.body).toContain('lead@example.com');
    const csvDenied = await app.inject({
      method: 'GET',
      url: '/api/admin/leads.csv',
      headers: { authorization: `Bearer ${registered.json().token}` },
    });
    expect(csvDenied.statusCode).toBe(403);
  });

  it('returns helpful errors for non-HTML and failed pages', async () => {
    const text = await app.inject({
      method: 'POST',
      url: '/api/public/scan',
      payload: { url: new URL('/text', pageUrl).toString() },
    });
    expect(text.statusCode).toBe(502);
    expect(text.json().error).toContain('does not return an HTML page');

    const missing = await app.inject({
      method: 'POST',
      url: '/api/public/scan',
      payload: { url: new URL('/missing', pageUrl).toString() },
    });
    expect(missing.statusCode).toBe(502);
    expect(missing.json().error).toContain('HTTP 404');

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/public/scan',
      payload: { url: 'not a url' },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('rejects private addresses when default configuration is used', async () => {
    const safeApp = await buildApp({
      repo: new InMemoryRepository(),
      token: 'admin-token',
      webDir: null,
    });
    try {
      const res = await safeApp.inject({
        method: 'POST',
        url: '/api/public/scan',
        payload: { url: 'http://127.0.0.1/' },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toContain('Private and internal');
    } finally {
      await safeApp.close();
    }
  });

  it('rate limits public scans per IP', async () => {
    const limited = await buildApp({
      repo: new InMemoryRepository(),
      token: 'admin-token',
      webDir: null,
      publicScan: { allowPrivateUrls: true, rateLimit: { max: 1 } },
    });
    try {
      const first = await limited.inject({
        method: 'POST',
        url: '/api/public/scan',
        payload: { url: pageUrl },
      });
      expect(first.statusCode).toBe(200);
      const second = await limited.inject({
        method: 'POST',
        url: '/api/public/scan',
        payload: { url: pageUrl },
      });
      expect(second.statusCode).toBe(429);
      expect(second.headers['retry-after']).toBeTruthy();
    } finally {
      await limited.close();
    }
  });

  it('rate limits result, lead and pageview endpoints per IP', async () => {
    const limited = await buildApp({
      repo: new InMemoryRepository(),
      token: 'admin-token',
      webDir: null,
      publicScan: {
        allowPrivateUrls: true,
        rateLimit: { max: 10 },
        resultRateLimit: { max: 1 },
        leadRateLimit: { max: 1 },
        analyticsRateLimit: { max: 1 },
      },
    });
    try {
      const scan = await limited.inject({
        method: 'POST',
        url: '/api/public/scan',
        payload: { url: pageUrl },
      });
      const token = scan.json().shareToken as string;

      expect((await limited.inject({ method: 'GET', url: `/api/public/scan/${token}` })).statusCode).toBe(200);
      expect((await limited.inject({ method: 'GET', url: `/api/public/scan/${token}` })).statusCode).toBe(429);

      const lead = { method: 'POST' as const, url: `/api/public/scan/${token}/email`, payload: { email: 'lead@example.com' } };
      expect((await limited.inject(lead)).statusCode).toBe(200);
      expect((await limited.inject(lead)).statusCode).toBe(429);

      const pageview = {
        method: 'POST' as const,
        url: '/api/public/analytics/pageview',
        payload: { path: '/' },
      };
      expect((await limited.inject(pageview)).statusCode).toBe(204);
      expect((await limited.inject(pageview)).statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
