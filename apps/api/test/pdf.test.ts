import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';

describe('Report PDF export', () => {
  const repo = new InMemoryRepository();
  let app: FastifyInstance;
  let reportId: string;
  const shareToken = 'pdftoken';

  beforeAll(async () => {
    app = await buildApp({ repo, token: 'secret', webDir: null });
    const project = await repo.createProject('Acme');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Main',
      url: 'https://example.com',
    });
    const report = await repo.createReport({
      projectId: project.id,
      targetId: target.id,
      standard: 'WCAG 2.2 AA',
      html: '<!doctype html><html lang="en"><head><title>Report</title></head><body><h1>Accessibility report</h1><p>Acme</p></body></html>',
      shareToken,
    });
    reportId = report.id;
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  it('returns a PDF for the authenticated report endpoint', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/reports/${reportId}/pdf`,
      headers: { authorization: 'Bearer secret' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  }, 60000);

  it('returns a PDF for the public share link', async () => {
    const res = await app.inject({ method: 'GET', url: `/share/reports/${shareToken}/pdf` });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  }, 60000);

  it('requires auth for the authenticated PDF endpoint', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/reports/${reportId}/pdf` });
    expect(res.statusCode).toBe(401);
  });
});
