import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import type { Issue } from '@accesspatch/core';
import type { DrupalClient } from '@accesspatch/drupal';
import { buildApp } from '../src/app.js';

class FakeDrupal implements DrupalClient {
  pages = [
    {
      id: 'n1',
      slug: '/home',
      title: 'Home',
      bodyHtml: '<html lang="en"><head><title>Home</title></head><body><main><img src="a.png"></main></body></html>',
      format: 'full_html',
    },
  ];

  async listPages() {
    return this.pages;
  }

  async updatePage(id: string, bodyHtml: string) {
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

describe('Drupal integration', () => {
  let app: FastifyInstance;
  let repo: InMemoryRepository;
  const drupal = new FakeDrupal();
  const auth = { authorization: 'Bearer secret' };

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'secret',
      webDir: null,
      drupalClient: drupal,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('applies fixes to Drupal pages, records fixes and audit', async () => {
    const project = await repo.createProject('Acme');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Drupal site',
      url: 'https://cms.example.com',
    });
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });

    const res = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/drupal/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().applied).toBe(1);
    expect(res.json().fixesRecorded).toBe(1);
    expect(drupal.pages[0].bodyHtml).toContain('alt');
    const fixes = await repo.listFixes(target.id);
    expect(fixes[0].status).toBe('applied');
    const events = await repo.listAuditEvents(project.id);
    expect(events.some((event) => event.action === 'drupal.applied')).toBe(true);
  });

  it('returns 400 when Drupal is not configured', async () => {
    const other = await buildApp({ repo, token: 'secret', webDir: null });
    const project = await repo.createProject('NoDrupal');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'X',
      url: 'https://example.com',
    });
    const res = await other.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/drupal/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
    await other.close();
  });
});
