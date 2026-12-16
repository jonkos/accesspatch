import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import type { Issue } from '@accesspatch/core';
import type { ShopifyClient } from '@accesspatch/shopify';
import { buildApp } from '../src/app.js';

class FakeShopify implements ShopifyClient {
  pages = [{ id: 1, handle: 'home', title: 'Home', bodyHtml: '<main><img src="a.png"></main>' }];

  async listPages() {
    return this.pages;
  }

  async updatePage(id: number, bodyHtml: string) {
    const page = this.pages.find((item) => item.id === id);
    if (!page) throw new Error('missing page');
    page.bodyHtml = bodyHtml;
    return page;
  }
}

const imageIssue: Issue = {
  ruleId: 'image-alt',
  wcag: '1.1.1',
  severity: 'critical',
  message: 'Image is missing an alt attribute.',
  target: 'img[src="a.png"]',
  fixable: true,
};

describe('Shopify integration', () => {
  let app: FastifyInstance;
  let repo: InMemoryRepository;
  const shopify = new FakeShopify();
  const auth = { authorization: 'Bearer secret' };

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'secret',
      webDir: null,
      shopifyClient: shopify,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('applies fixes to Shopify pages and records fixes', async () => {
    const project = await repo.createProject('Acme');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Shopify store',
      url: 'https://acme.myshopify.com',
    });
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });

    const res = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/shopify/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.applied).toBe(1);
    expect(body.fixesRecorded).toBe(1);
    expect(shopify.pages[0].bodyHtml).toContain('alt');

    const fixes = await repo.listFixes(target.id);
    expect(fixes[0].status).toBe('applied');
  });

  it('returns 400 when Shopify is not configured', async () => {
    const other = await buildApp({ repo, token: 'secret', webDir: null });
    const project = await repo.createProject('NoShopify');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'X',
      url: 'https://example.com',
    });

    const res = await other.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/shopify/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
    await other.close();
  });
});
