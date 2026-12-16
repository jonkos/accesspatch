import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import type { Issue } from '@accesspatch/core';
import type { WordPressClient } from '@accesspatch/wordpress';
import { buildApp } from '../src/app.js';

class FakeWordPress implements WordPressClient {
  pages = [
    {
      id: 1,
      slug: 'home',
      title: 'Home',
      content:
        '<html lang="en"><head><title>Home</title></head><body><main><img src="a.png"></main></body></html>',
    },
  ];

  async listPages() {
    return this.pages;
  }

  async updatePage(id: number, content: string) {
    const page = this.pages.find((item) => item.id === id);
    if (!page) throw new Error('missing page');
    page.content = content;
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

describe('WordPress integration', () => {
  let app: FastifyInstance;
  let repo: InMemoryRepository;
  const wp = new FakeWordPress();
  const auth = { authorization: 'Bearer secret' };

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'secret',
      webDir: null,
      wordpressClient: wp,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('applies fixes to WordPress pages and records fixes', async () => {
    const project = await repo.createProject('Acme');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'WP site',
      url: 'https://wp.example.com',
    });
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });

    const res = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/wordpress/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.applied).toBe(1);
    expect(body.fixesRecorded).toBe(1);
    expect(wp.pages[0].content).toContain('alt');

    const fixes = await repo.listFixes(target.id);
    expect(fixes[0].status).toBe('applied');
  });

  it('returns 400 when WordPress is not configured', async () => {
    const other = await buildApp({ repo, token: 'secret', webDir: null });
    const project = await repo.createProject('NoWP');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'X',
      url: 'https://example.com',
    });

    const res = await other.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/wordpress/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
    await other.close();
  });
});
