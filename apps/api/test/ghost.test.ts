import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import type { Issue } from '@accesspatch/core';
import type { GhostClient } from '@accesspatch/ghost';
import { buildApp } from '../src/app.js';

class FakeGhost implements GhostClient {
  pages = [
    {
      id: 'p1',
      slug: 'home',
      title: 'Home',
      html: '<html lang="en"><head><title>Home</title></head><body><main><img src="a.png"></main></body></html>',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  async listPages() {
    return this.pages;
  }

  async updatePage(id: string, html: string) {
    const page = this.pages.find((item) => item.id === id);
    if (!page) throw new Error('missing page');
    page.html = html;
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

describe('Ghost integration', () => {
  let app: FastifyInstance;
  let repo: InMemoryRepository;
  const ghost = new FakeGhost();
  const auth = { authorization: 'Bearer secret' };

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'secret',
      webDir: null,
      ghostClient: ghost,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('applies fixes to Ghost pages, records fixes and audit', async () => {
    const project = await repo.createProject('Acme');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Ghost site',
      url: 'https://blog.example.com',
    });
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });

    const res = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/ghost/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().applied).toBe(1);
    expect(res.json().fixesRecorded).toBe(1);
    expect(ghost.pages[0].html).toContain('alt');
    const fixes = await repo.listFixes(target.id);
    expect(fixes[0].status).toBe('applied');
    const events = await repo.listAuditEvents(project.id);
    expect(events.some((event) => event.action === 'ghost.applied')).toBe(true);
  });

  it('returns 400 when Ghost is not configured', async () => {
    const other = await buildApp({ repo, token: 'secret', webDir: null });
    const project = await repo.createProject('NoGhost');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'X',
      url: 'https://example.com',
    });
    const res = await other.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/ghost/apply`,
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
    await other.close();
  });
});
