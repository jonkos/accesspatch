import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import type { FastifyInstance } from 'fastify';
import type { Issue } from '@accesspatch/core';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';
import { toCsv } from '../src/evidence.js';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

const imageIssue: Issue = {
  ruleId: 'image-alt',
  wcag: '1.1.1',
  severity: 'critical',
  message: 'Image is missing an alt attribute.',
  target: 'img[src="a.png"]',
  fixable: true,
};

describe('Evidence pack export', () => {
  let repo: InMemoryRepository;
  let app: FastifyInstance;

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({ repo, token: 'admin-token', webDir: null });
  });

  afterAll(async () => {
    await app.close();
  });

  it('escapes CSV values containing commas and quotes', () => {
    expect(toCsv(['a', 'b'], [['x, y', 'say "hi"']])).toBe('a,b\r\n"x, y","say ""hi"""\r\n');
  });

  it('builds a ZIP with manifest, JSON, CSV and report files', async () => {
    const owner = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'evidence-owner@example.com', password: 'password123', name: 'Owner' },
      })
    ).json();
    const project = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: bearer(owner.token),
        payload: { name: 'Evidence Project' },
      })
    ).json();
    const target = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/targets`,
        headers: bearer(owner.token),
        payload: { name: 'Storefront', url: 'https://shop.example.com' },
      })
    ).json();
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });
    await repo.updateScan(scan.id, {
      status: 'done',
      issueCount: 1,
      finishedAt: new Date().toISOString(),
    });
    const issue = (await repo.listIssues(target.id))[0];
    const fix = await repo.createFix({ issueId: issue.id, ruleId: issue.ruleId });

    const reportRes = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/report`,
      headers: bearer(owner.token),
      payload: { standard: 'WCAG 2.2 AA' },
    });
    expect(reportRes.statusCode).toBe(201);
    const report = reportRes.json();

    const res = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/evidence`,
      headers: bearer(owner.token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/zip');
    expect(res.headers['content-disposition']).toContain(
      'attachment; filename="accesspatch-evidence-evidence-project-',
    );
    expect(res.headers['cache-control']).toBe('no-store');

    const unzipped = unzipSync(new Uint8Array(res.rawPayload));
    const names = Object.keys(unzipped).sort();
    expect(names).toEqual(
      expect.arrayContaining([
        'audit-log.csv',
        'audit-log.json',
        'fixes.csv',
        'issues.csv',
        'issues.json',
        'manifest.json',
        'project.json',
        'reports.csv',
        'reports.json',
        `reports/${report.id}.html`,
        'scans.csv',
        'targets.csv',
      ]),
    );

    const read = (name: string) => strFromU8(unzipped[name]);
    const manifest = JSON.parse(read('manifest.json')) as {
      format: string;
      project: { id: string; name: string };
      counts: Record<string, number>;
      files: string[];
    };
    expect(manifest.format).toBe('accesspatch-evidence-pack');
    expect(manifest.project.id).toBe(project.id);
    expect(manifest.counts).toMatchObject({
      targets: 1,
      members: 1,
      issues: 1,
      scans: 1,
      fixes: 1,
      reports: 1,
    });
    expect(manifest.counts.auditEvents).toBeGreaterThanOrEqual(3);
    expect(manifest.files).toEqual(expect.arrayContaining(['issues.json', 'audit-log.csv']));

    const issues = JSON.parse(read('issues.json')) as Array<{ ruleId: string; targetName: string }>;
    expect(issues).toEqual([
      expect.objectContaining({ ruleId: 'image-alt', targetName: 'Storefront' }),
    ]);
    expect(read('issues.csv')).toContain('image-alt');
    expect(read('scans.csv')).toContain('Storefront');
    expect(read('fixes.csv')).toContain(fix.id);
    expect(read('reports.csv')).toContain(report.id);
    expect(read('reports.json')).toContain(report.id);
    expect(read(`reports/${report.id}.html`)).toContain('Evidence Project');

    const auditEvents = JSON.parse(read('audit-log.json')) as Array<{ action: string }>;
    expect(auditEvents.map((event) => event.action)).toEqual(
      expect.arrayContaining(['project.created', 'target.created', 'report.created']),
    );
    expect(read('audit-log.csv')).toContain('project.created');
    expect(read('project.json')).toContain('Evidence Project');

    const after = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/audit?limit=100`,
      headers: bearer(owner.token),
    });
    expect(after.json().some((event: { action: string }) => event.action === 'evidence.exported')).toBe(
      true,
    );

    const outsider = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'evidence-outsider@example.com', password: 'password123' },
      })
    ).json();
    const denied = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/evidence`,
      headers: bearer(outsider.token),
    });
    expect(denied.statusCode).toBe(403);

    const viewer = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'evidence-viewer@example.com', password: 'password123' },
      })
    ).json();
    await repo.addProjectMember(project.id, viewer.user.id, 'viewer');
    const viewerPack = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/evidence`,
      headers: bearer(viewer.token),
    });
    expect(viewerPack.statusCode).toBe(200);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/projects/00000000-0000-0000-0000-000000000000/evidence',
      headers: bearer(owner.token),
    });
    expect(missing.statusCode).toBe(404);
  });
});
