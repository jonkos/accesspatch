import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('Project audit log', () => {
  let repo: InMemoryRepository;
  let app: FastifyInstance;
  let server: Server;
  let pageUrl: string;

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        '<!doctype html><html lang="en"><head><title>Audit test</title></head><body><main><img src="/x.png"></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test server address');
    pageUrl = `http://127.0.0.1:${address.port}/`;

    repo = new InMemoryRepository();
    app = await buildApp({ repo, token: 'admin-token', webDir: null });
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('records project changes and exposes them through the guarded audit endpoint', async () => {
    const owner = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'audit-owner@example.com', password: 'password123', name: 'Owner' },
      })
    ).json();

    const project = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: bearer(owner.token),
        payload: { name: 'Audit project' },
      })
    ).json();

    const target = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/targets`,
        headers: bearer(owner.token),
        payload: { name: 'Main', url: pageUrl },
      })
    ).json();

    const scan = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/scan`,
      headers: bearer(owner.token),
    });
    expect(scan.statusCode).toBe(200);

    const issue = (await repo.listIssues(target.id)).find((item) => item.fixable);
    expect(issue).toBeTruthy();
    const fix = await app.inject({
      method: 'POST',
      url: `/api/issues/${issue!.id}/fix`,
      headers: bearer(owner.token),
    });
    expect(fix.statusCode).toBe(201);
    const fixId = fix.json().id;

    const patchedFix = await app.inject({
      method: 'PATCH',
      url: `/api/fixes/${fixId}`,
      headers: bearer(owner.token),
      payload: { status: 'pr_opened', prUrl: 'https://github.com/acme/site/pull/1' },
    });
    expect(patchedFix.statusCode).toBe(200);

    const report = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/report`,
      headers: bearer(owner.token),
      payload: {},
    });
    expect(report.statusCode).toBe(201);

    const updatedProject = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: bearer(owner.token),
      payload: { name: 'Renamed project' },
    });
    expect(updatedProject.statusCode).toBe(200);

    const viewer = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'audit-viewer@example.com', password: 'password123' },
      })
    ).json();
    const added = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/members`,
      headers: bearer(owner.token),
      payload: { email: 'audit-viewer@example.com', role: 'viewer' },
    });
    expect(added.statusCode).toBe(201);
    const promoted = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/members/${viewer.user.id}`,
      headers: bearer(owner.token),
      payload: { role: 'editor' },
    });
    expect(promoted.statusCode).toBe(200);
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/members/${viewer.user.id}`,
      headers: bearer(owner.token),
    });
    expect(removed.statusCode).toBe(204);
    const addedAgain = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/members`,
      headers: bearer(owner.token),
      payload: { email: 'audit-viewer@example.com', role: 'viewer' },
    });
    expect(addedAgain.statusCode).toBe(201);

    const deletedTarget = await app.inject({
      method: 'DELETE',
      url: `/api/targets/${target.id}`,
      headers: bearer(owner.token),
    });
    expect(deletedTarget.statusCode).toBe(204);

    const failingTarget = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/targets`,
        headers: bearer(owner.token),
        payload: { name: 'Broken', url: 'http://127.0.0.1:1/' },
      })
    ).json();
    const failedScan = await app.inject({
      method: 'POST',
      url: `/api/targets/${failingTarget.id}/scan`,
      headers: bearer(owner.token),
    });
    expect(failedScan.statusCode).toBe(502);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/audit?limit=100`,
      headers: bearer(owner.token),
    });
    expect(auditRes.statusCode).toBe(200);
    const events = auditRes.json() as Array<{
      action: string;
      actorType: string;
      actorEmail: string | null;
      entityType: string | null;
      entityId: string | null;
      metadata: Record<string, unknown> | null;
    }>;
    const actions = new Set(events.map((event) => event.action));
    for (const expected of [
      'project.created',
      'project.updated',
      'target.created',
      'target.deleted',
      'scan.completed',
      'scan.failed',
      'fix.created',
      'fix.updated',
      'report.created',
      'member.added',
      'member.updated',
      'member.removed',
    ]) {
      expect(actions.has(expected)).toBe(true);
    }

    const created = events.find((event) => event.action === 'project.created');
    expect(created?.actorType).toBe('user');
    expect(created?.actorEmail).toBe('audit-owner@example.com');
    const scanCompleted = events.find((event) => event.action === 'scan.completed');
    expect(scanCompleted?.metadata?.issues).toBeGreaterThanOrEqual(1);
    expect(scanCompleted?.metadata?.targetId).toBe(target.id);
    const memberAdded = events.find((event) => event.action === 'member.added');
    expect(memberAdded?.entityType).toBe('user');
    expect(memberAdded?.metadata?.email).toBe('audit-viewer@example.com');
    const planEvents = events.filter((event) => event.action === 'plan.changed');
    expect(planEvents).toEqual([]);

    const page = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/audit?limit=3&offset=1`,
      headers: bearer(owner.token),
    });
    expect(page.statusCode).toBe(200);
    expect(page.json()).toHaveLength(3);
    expect(page.json().map((event: { action: string }) => event.action)).toEqual(
      events.slice(1, 4).map((event) => event.action),
    );

    const viewerRead = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/audit`,
      headers: bearer(viewer.token),
    });
    expect(viewerRead.statusCode).toBe(200);

    const outsider = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'audit-outsider@example.com', password: 'password123' },
      })
    ).json();
    const denied = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/audit`,
      headers: bearer(outsider.token),
    });
    expect(denied.statusCode).toBe(403);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/projects/00000000-0000-0000-0000-000000000000/audit',
      headers: bearer(owner.token),
    });
    expect(missing.statusCode).toBe(404);
  });
});
