import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Pool } from 'pg';
import type { Issue } from '@accesspatch/core';
import { PostgresRepository, createPool, runMigrations } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

const imageIssue: Issue = {
  ruleId: 'image-alt',
  wcag: '1.1.1',
  severity: 'critical',
  message: 'Image is missing an alt attribute.',
  target: 'img[src="a.png"]',
  fixable: true,
};

const langIssue: Issue = {
  ruleId: 'html-has-lang',
  wcag: '3.1.1',
  severity: 'serious',
  message: 'The <html> element is missing a lang attribute.',
  target: 'html',
  fixable: false,
};

(databaseUrl ? describe : describe.skip)('PostgresRepository', () => {
  let pool: Pool;
  let repo: PostgresRepository;

  beforeAll(async () => {
    pool = createPool(databaseUrl as string);
    await runMigrations(pool);
    await pool.query('truncate projects, users cascade');
    repo = new PostgresRepository(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('persists projects, targets, scans and merges issues across scans', async () => {
    const project = await repo.createProject('Acme');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Main site',
      url: 'https://example.com',
    });

    const scan1 = await repo.createScan(target.id);
    const first = await repo.applyScanResult({
      scanId: scan1.id,
      targetId: target.id,
      issues: [imageIssue, langIssue],
    });
    expect(first).toEqual({ created: 2, updated: 0, fixed: 0, regressed: 0 });

    const scan2 = await repo.createScan(target.id);
    const second = await repo.applyScanResult({
      scanId: scan2.id,
      targetId: target.id,
      issues: [imageIssue],
    });
    expect(second).toEqual({ created: 0, updated: 1, fixed: 1, regressed: 0 });

    const fixed = await repo.listIssues(target.id, 'fixed');
    expect(fixed.map((issue) => issue.ruleId)).toEqual(['html-has-lang']);

    const scan3 = await repo.createScan(target.id);
    const third = await repo.applyScanResult({
      scanId: scan3.id,
      targetId: target.id,
      issues: [imageIssue, langIssue],
    });
    expect(third.regressed).toBe(1);
    expect(await repo.countScansForProjectSince(project.id, '2000-01-01T00:00:00.000Z')).toBe(3);

    const fix = await repo.createFix({ issueId: fixed[0].id, ruleId: 'html-has-lang' });
    const opened = await repo.updateFix(fix.id, {
      status: 'pr_opened',
      prUrl: 'https://github.com/acme/site/pull/1',
    });
    expect(opened?.status).toBe('pr_opened');

    expect(project.digestFrequency).toBe('off');
    const branded = await repo.updateProject(project.id, {
      brandName: 'Acme Agency',
      brandColor: '#112233',
      digestFrequency: 'daily',
      digestLastSentAt: '2026-01-01T00:00:00.000Z',
    });
    expect(branded?.brandName).toBe('Acme Agency');
    expect(branded?.digestFrequency).toBe('daily');
    expect(branded?.digestLastSentAt).toBe('2026-01-01T00:00:00.000Z');

    const report = await repo.createReport({
      projectId: project.id,
      targetId: target.id,
      standard: 'WCAG 2.2 AA',
      html: '<h1>Report</h1>',
      shareToken: 'pgshare123',
    });
    expect((await repo.getReport(report.id))?.html).toContain('Report');
    expect((await repo.getReportByShareToken('pgshare123'))?.id).toBe(report.id);

    await repo.deleteProject(project.id);
    expect(await repo.listTargets(project.id)).toEqual([]);
    expect(await repo.listReports(target.id)).toEqual([]);
    expect(await repo.listIssues(target.id)).toEqual([]);
  });

  it('persists users, sessions and project members', async () => {
    const user = await repo.createUser({
      email: 'pg@example.com',
      name: 'PG',
      passwordHash: 'hash',
    });
    expect((await repo.listUsers()).map((item) => item.email)).toContain('pg@example.com');
    const session = await repo.createSession({
      userId: user.id,
      tokenHash: 'pgth',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(session.userId).toBe(user.id);
    expect((await repo.getSessionByTokenHash('pgth', '2026-01-01T00:00:00.000Z'))?.user.email).toBe(
      'pg@example.com',
    );

    const project = await repo.createProject('Team');
    const member = await repo.addProjectMember(project.id, user.id, 'editor');
    expect(member.role).toBe('editor');
    expect((await repo.listProjectsForUser(user.id)).map((p) => p.id)).toEqual([project.id]);
    expect((await repo.getProjectMember(project.id, user.id))?.email).toBe('pg@example.com');
    expect((await repo.updateProjectMember(project.id, user.id, 'viewer'))?.role).toBe('viewer');
    expect((await repo.listProjectMembers(project.id)).map((m) => m.role)).toEqual(['viewer']);
    expect(await repo.removeProjectMember(project.id, user.id)).toBe(true);

    const secondSession = await repo.createSession({
      userId: user.id,
      tokenHash: 'pgth2',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(
      (
        await repo.listSessionsForUser(user.id, '2026-01-01T00:00:00.000Z')
      ).map((item) => item.id),
    ).toEqual(expect.arrayContaining([session.id, secondSession.id]));
    expect(await repo.deleteOtherSessions(user.id, 'pgth')).toBe(1);
    expect(await repo.deleteSessionById(user.id, session.id)).toBe(true);
    expect(await repo.deleteSession('pgth')).toBe(false);
    expect((await repo.updateUserProfile(user.id, { name: 'PG New' }))?.name).toBe('PG New');
  });

  it('persists public scan results, leads and page views', async () => {
    const scan = await repo.createPublicScan({
      shareToken: 'pg-share-1',
      url: 'https://example.com/',
      hostname: 'example.com',
      result: { totalIssues: 3, issues: [] },
    });
    expect((await repo.getPublicScanByShareToken('pg-share-1'))?.result).toEqual({
      totalIssues: 3,
      issues: [],
    });
    expect(await repo.setPublicScanLead('pg-share-1', 'pg-lead@example.com')).toBe(true);
    expect((await repo.getPublicScanByShareToken('pg-share-1'))?.leadEmail).toBe(
      'pg-lead@example.com',
    );
    expect(await repo.setPublicScanLead('missing', 'x@example.com')).toBe(false);
    expect((await repo.listPublicScans('2000-01-01T00:00:00.000Z')).map((item) => item.id)).toEqual([
      scan.id,
    ]);
    expect(await repo.listPublicScans('3000-01-01T00:00:00.000Z')).toEqual([]);

    await repo.createPageView({ site: 'website', path: '/', referrer: 'https://example.org/' });
    await repo.createPageView({ site: 'website', path: '/scan', referrer: null });
    expect((await repo.listPageViews('2000-01-01T00:00:00.000Z')).map((view) => view.path)).toEqual(
      ['/', '/scan'],
    );
    expect(await repo.listPageViews('3000-01-01T00:00:00.000Z')).toEqual([]);
  });

  it('persists project invitations with revocation and acceptance', async () => {
    const project = await repo.createProject('PG Invites');
    const first = await repo.createProjectInvite({
      projectId: project.id,
      email: 'pg-invitee@example.com',
      role: 'editor',
      tokenHash: 'pg-invite-hash-1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(first.role).toBe('editor');
    expect(await repo.listProjectInvites(project.id)).toHaveLength(1);

    const second = await repo.createProjectInvite({
      projectId: project.id,
      email: 'pg-invitee@example.com',
      role: 'viewer',
      tokenHash: 'pg-invite-hash-2',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    const list = await repo.listProjectInvites(project.id);
    expect(list.find((invite) => invite.id === first.id)?.revokedAt).toBeTruthy();
    expect(list.find((invite) => invite.id === second.id)?.revokedAt).toBeNull();

    expect(
      await repo.getProjectInviteByTokenHash('pg-invite-hash-1', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();
    const accepted = await repo.acceptProjectInvite(
      'pg-invite-hash-2',
      '2026-01-01T00:00:00.000Z',
    );
    expect(accepted?.acceptedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(
      await repo.acceptProjectInvite('pg-invite-hash-2', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();

    const third = await repo.createProjectInvite({
      projectId: project.id,
      email: 'pg-other@example.com',
      role: 'viewer',
      tokenHash: 'pg-invite-hash-3',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(await repo.revokeProjectInvite(project.id, third.id)).toBe(true);
    expect(await repo.revokeProjectInvite(project.id, third.id)).toBe(false);

    await repo.deleteProject(project.id);
    expect(await repo.listProjectInvites(project.id)).toEqual([]);
  });

  it('persists audit events with metadata and paging', async () => {
    const project = await repo.createProject('PG Audit');
    const other = await repo.createProject('Other Audit');
    const created = await repo.createAuditEvent({
      projectId: project.id,
      actorType: 'user',
      actorId: '00000000-0000-0000-0000-000000000001',
      actorEmail: 'pg-audit@example.com',
      action: 'project.created',
      entityType: 'project',
      entityId: project.id,
      metadata: { name: 'PG Audit' },
    });
    expect(created.action).toBe('project.created');
    expect(created.metadata).toEqual({ name: 'PG Audit' });

    await repo.createAuditEvent({
      projectId: project.id,
      actorType: 'system',
      action: 'scan.completed',
      metadata: { issues: 4 },
    });
    await repo.createAuditEvent({
      projectId: other.id,
      actorType: 'admin',
      action: 'project.created',
    });

    const events = await repo.listAuditEvents(project.id);
    expect(events.map((event) => event.action)).toEqual(['scan.completed', 'project.created']);
    expect(events.find((event) => event.action === 'project.created')?.actorEmail).toBe(
      'pg-audit@example.com',
    );
    expect(events[0].metadata).toEqual({ issues: 4 });
    expect(await repo.listAuditEvents(project.id, { limit: 1, offset: 1 })).toHaveLength(1);
    expect(await repo.listAuditEvents(other.id)).toHaveLength(1);
  });

  it('persists password reset tokens and deletes all user sessions', async () => {
    const user = await repo.createUser({
      email: 'pg-reset@example.com',
      passwordHash: 'hash',
    });
    await repo.createSession({
      userId: user.id,
      tokenHash: 'pgpws1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    await repo.createPasswordReset({
      userId: user.id,
      tokenHash: 'pgpr1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    await repo.createPasswordReset({
      userId: user.id,
      tokenHash: 'pgpr2',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(await repo.consumePasswordReset('pgpr1', '2026-01-01T00:00:00.000Z')).toBeNull();
    expect(await repo.consumePasswordReset('pgpr2', '2026-01-01T00:00:00.000Z')).toBe(user.id);
    expect(await repo.consumePasswordReset('pgpr2', '2026-01-01T00:00:00.000Z')).toBeNull();

    await repo.createPasswordReset({
      userId: user.id,
      tokenHash: 'pgpr3',
      expiresAt: '2000-01-01T00:00:00.000Z',
    });
    expect(await repo.consumePasswordReset('pgpr3', '2026-01-01T00:00:00.000Z')).toBeNull();
    expect(await repo.deleteSessionsForUser(user.id)).toBe(1);
    expect(await repo.getSessionByTokenHash('pgpws1', '2026-01-01T00:00:00.000Z')).toBeNull();
  });
});
