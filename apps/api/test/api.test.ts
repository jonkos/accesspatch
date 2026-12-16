import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';
import { Scheduler } from '../src/scheduler.js';

const pageHtml =
  '<!doctype html><html><head></head><body><img src="a.png"></body></html>';

describe('API', () => {
  let server: Server;
  let baseUrl: string;
  let app: FastifyInstance;
  let repo: InMemoryRepository;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(pageHtml);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No server address');
    baseUrl = `http://127.0.0.1:${address.port}`;

    repo = new InMemoryRepository();
    app = await buildApp({ repo, token: 'secret', render: false, webDir: null });
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('requires a token for API routes but not health', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);

    const denied = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(denied.statusCode).toBe(401);

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: 'Bearer secret' },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it('runs project -> target -> scan -> issues -> fix -> report', async () => {
    const auth = { authorization: 'Bearer secret' };

    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: auth,
      payload: { name: 'Acme' },
    });
    expect(projectRes.statusCode).toBe(201);
    const project = projectRes.json();

    const targetRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: auth,
      payload: { name: 'Main', url: baseUrl },
    });
    expect(targetRes.statusCode).toBe(201);
    const target = targetRes.json();

    const scanRes = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/scan`,
      headers: auth,
    });
    expect(scanRes.statusCode).toBe(200);
    const scan = scanRes.json();
    expect(scan.scan.status).toBe('done');
    expect(scan.counts.created).toBe(3);

    const issuesRes = await app.inject({
      method: 'GET',
      url: `/api/targets/${target.id}/issues`,
      headers: auth,
    });
    expect(issuesRes.statusCode).toBe(200);
    const issues = issuesRes.json();
    expect(issues).toHaveLength(3);

    const fixable = issues.find((issue: { fixable: boolean }) => issue.fixable);
    expect(fixable).toBeTruthy();

    const fixRes = await app.inject({
      method: 'POST',
      url: `/api/issues/${fixable.id}/fix`,
      headers: auth,
    });
    expect(fixRes.statusCode).toBe(201);
    expect(fixRes.json().status).toBe('proposed');

    const reportRes = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/report`,
      headers: auth,
      payload: { standard: 'EAA' },
    });
    expect(reportRes.statusCode).toBe(201);
    const report = reportRes.json();

    const view = await app.inject({
      method: 'GET',
      url: `/api/reports/${report.id}/view`,
      headers: auth,
    });
    expect(view.statusCode).toBe(200);
    expect(view.headers['content-type']).toContain('text/html');
    expect(view.body).toContain('Acme');
    expect(view.body).toContain('image-alt');
  });

  it('supports project branding and public report share links', async () => {
    const auth = { authorization: 'Bearer secret' };

    const projectRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: auth,
      payload: { name: 'Branded' },
    });
    const project = projectRes.json();

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: auth,
      payload: { brandName: 'Acme Agency', brandColor: '#112233' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().brandName).toBe('Acme Agency');

    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Main',
      url: baseUrl,
    });

    const reportRes = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/report`,
      headers: auth,
      payload: { standard: 'WCAG 2.2 AA' },
    });
    expect(reportRes.statusCode).toBe(201);
    const report = reportRes.json();
    expect(report.shareToken).toBeTruthy();

    const shared = await app.inject({
      method: 'GET',
      url: `/share/reports/${report.shareToken}`,
    });
    expect(shared.statusCode).toBe(200);
    expect(shared.body).toContain('Prepared by Acme Agency');
    expect(shared.body).toContain('--brand: #112233');

    const missing = await app.inject({ method: 'GET', url: '/share/reports/nope' });
    expect(missing.statusCode).toBe(404);
  });

  it('scans due targets via the scheduler and skips manual or recent ones', async () => {
    const project = await repo.createProject('Sched');
    await repo.updateProject(project.id, { plan: 'pro' });
    const due = await repo.createTarget({
      projectId: project.id,
      name: 'Daily',
      url: baseUrl,
      schedule: 'daily',
    });
    const manual = await repo.createTarget({
      projectId: project.id,
      name: 'Manual',
      url: baseUrl,
      schedule: 'manual',
    });

    const scheduler = new Scheduler({ repo });

    const first = await scheduler.tick();
    expect(first).toContain(due.id);
    expect(first).not.toContain(manual.id);

    const second = await scheduler.tick();
    expect(second).toEqual([]);

    const free = await repo.createProject('FreeSched');
    const freeDaily = await repo.createTarget({
      projectId: free.id,
      name: 'Free daily',
      url: baseUrl,
      schedule: 'daily',
    });
    const freeTick = await scheduler.tick();
    expect(freeTick).not.toContain(freeDaily.id);
  });
});
