import { describe, it, expect } from 'vitest';
import type { Issue } from '@accesspatch/core';
import { InMemoryRepository, fingerprintIssue } from '../src/index.js';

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

describe('fingerprintIssue', () => {
  it('is stable for the same issue and differs for another', () => {
    expect(fingerprintIssue(imageIssue)).toBe(fingerprintIssue({ ...imageIssue }));
    expect(fingerprintIssue(imageIssue)).not.toBe(fingerprintIssue(langIssue));
  });
});

describe('InMemoryRepository', () => {
  it('merges scan results and tracks fixed and regressed issues', async () => {
    const repo = new InMemoryRepository();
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
    expect((await repo.listIssues(target.id, 'fixed')).map((issue) => issue.ruleId)).toEqual([
      'html-has-lang',
    ]);

    const scan3 = await repo.createScan(target.id);
    const third = await repo.applyScanResult({
      scanId: scan3.id,
      targetId: target.id,
      issues: [imageIssue, langIssue],
    });
    expect(third.regressed).toBe(1);
    expect((await repo.listIssues(target.id, 'regressed')).map((issue) => issue.ruleId)).toEqual([
      'html-has-lang',
    ]);
  });

  it('counts scans for a project since a timestamp', async () => {
    const repo = new InMemoryRepository();
    const project = await repo.createProject('Counts');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'T',
      url: 'https://example.com',
    });
    await repo.createScan(target.id);
    await repo.createScan(target.id);

    expect(await repo.countScansForProjectSince(project.id, '2000-01-01T00:00:00.000Z')).toBe(2);
    expect(await repo.countScansForProjectSince(project.id, '2999-01-01T00:00:00.000Z')).toBe(0);
  });

  it('manages users, sessions and project members', async () => {
    const repo = new InMemoryRepository();
    const user = await repo.createUser({
      email: 'alice@example.com',
      name: 'Alice',
      passwordHash: 'hash',
    });
    expect(user.email).toBe('alice@example.com');
    expect((await repo.listUsers()).map((item) => item.email)).toContain('alice@example.com');
    expect((await repo.getUserByEmail('alice@example.com'))?.passwordHash).toBe('hash');
    expect(await repo.updateUserPassword(user.id, 'hash2')).toBe(true);
    expect((await repo.getUserByEmail('alice@example.com'))?.passwordHash).toBe('hash2');
    expect((await repo.updateUserProfile(user.id, { name: 'Alice B' }))?.name).toBe('Alice B');

    const session = await repo.createSession({
      userId: user.id,
      tokenHash: 'th1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(session.userId).toBe(user.id);
    expect((await repo.getSessionByTokenHash('th1', '2026-01-01T00:00:00.000Z'))?.user.email).toBe(
      'alice@example.com',
    );
    expect(await repo.getSessionByTokenHash('th1', '3000-01-01T00:00:00.000Z')).toBeNull();

    const project = await repo.createProject('Team');
    const member = await repo.addProjectMember(project.id, user.id, 'owner');
    expect(member.role).toBe('owner');
    expect((await repo.getProjectMember(project.id, user.id))?.email).toBe('alice@example.com');
    expect((await repo.listProjectsForUser(user.id)).map((p) => p.id)).toEqual([project.id]);
    expect((await repo.updateProjectMember(project.id, user.id, 'viewer'))?.role).toBe('viewer');
    expect((await repo.listProjectMembers(project.id)).map((m) => m.role)).toEqual(['viewer']);
    expect(await repo.removeProjectMember(project.id, user.id)).toBe(true);

    const secondSession = await repo.createSession({
      userId: user.id,
      tokenHash: 'th2',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(
      (
        await repo.listSessionsForUser(user.id, '2026-01-01T00:00:00.000Z')
      ).map((item) => item.id),
    ).toEqual(expect.arrayContaining([session.id, secondSession.id]));
    expect(await repo.deleteOtherSessions(user.id, 'th1')).toBe(1);
    expect(await repo.getSessionByTokenHash('th2', '2026-01-01T00:00:00.000Z')).toBeNull();
    expect(await repo.deleteSessionById(user.id, session.id)).toBe(true);
    expect(await repo.deleteSession('th1')).toBe(false);
  });

  it('consumes password reset tokens once and deletes all user sessions', async () => {
    const repo = new InMemoryRepository();
    const user = await repo.createUser({
      email: 'reset@example.com',
      passwordHash: 'hash',
    });
    await repo.createSession({
      userId: user.id,
      tokenHash: 's1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    await repo.createPasswordReset({
      userId: user.id,
      tokenHash: 'r1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    await repo.createPasswordReset({
      userId: user.id,
      tokenHash: 'r2',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(await repo.consumePasswordReset('r1', '2026-01-01T00:00:00.000Z')).toBeNull();
    expect(await repo.consumePasswordReset('r2', '2026-01-01T00:00:00.000Z')).toBe(user.id);
    expect(await repo.consumePasswordReset('r2', '2026-01-01T00:00:00.000Z')).toBeNull();

    await repo.createPasswordReset({
      userId: user.id,
      tokenHash: 'r3',
      expiresAt: '2000-01-01T00:00:00.000Z',
    });
    expect(await repo.consumePasswordReset('r3', '2026-01-01T00:00:00.000Z')).toBeNull();
    expect(await repo.deleteSessionsForUser(user.id)).toBe(1);
    expect(await repo.getSessionByTokenHash('s1', '2026-01-01T00:00:00.000Z')).toBeNull();
  });

  it('stores public scan results with leads and page views', async () => {
    const repo = new InMemoryRepository();
    const scan = await repo.createPublicScan({
      shareToken: 'share-token-1',
      url: 'https://example.com/',
      hostname: 'example.com',
      result: { totalIssues: 2, issues: [] },
    });
    expect(scan.leadEmail).toBeNull();
    expect((await repo.getPublicScanByShareToken('share-token-1'))?.result).toEqual({
      totalIssues: 2,
      issues: [],
    });
    expect(await repo.setPublicScanLead('share-token-1', 'lead@example.com')).toBe(true);
    expect(await repo.setPublicScanLead('missing', 'x@example.com')).toBe(false);
    expect((await repo.getPublicScanByShareToken('share-token-1'))?.leadEmail).toBe(
      'lead@example.com',
    );
    expect(await repo.getPublicScanByShareToken('missing')).toBeNull();

    await repo.createPageView({ site: 'website', path: '/', referrer: 'https://search.example/' });
    await repo.createPageView({ site: 'website', path: '/scan', referrer: null });
    expect((await repo.listPageViews('2000-01-01T00:00:00.000Z')).map((view) => view.path)).toEqual(
      ['/', '/scan'],
    );
    expect(await repo.listPageViews('3000-01-01T00:00:00.000Z')).toEqual([]);
    expect((await repo.listPublicScans('2000-01-01T00:00:00.000Z')).map((item) => item.id)).toEqual([
      scan.id,
    ]);
    expect(await repo.listPublicScans('3000-01-01T00:00:00.000Z')).toEqual([]);
  });

  it('creates, accepts and revokes project invitations', async () => {
    const repo = new InMemoryRepository();
    const project = await repo.createProject('Invites');
    const first = await repo.createProjectInvite({
      projectId: project.id,
      email: 'invitee@example.com',
      role: 'editor',
      tokenHash: 'invite-hash-1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(first.role).toBe('editor');
    expect(first.acceptedAt).toBeNull();
    expect((await repo.listProjectInvites(project.id)).map((invite) => invite.id)).toEqual([
      first.id,
    ]);

    const second = await repo.createProjectInvite({
      projectId: project.id,
      email: 'invitee@example.com',
      role: 'viewer',
      tokenHash: 'invite-hash-2',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    const afterSecond = await repo.listProjectInvites(project.id);
    expect(afterSecond.find((invite) => invite.id === first.id)?.revokedAt).toBeTruthy();
    expect(afterSecond.find((invite) => invite.id === second.id)?.revokedAt).toBeNull();

    expect(
      await repo.getProjectInviteByTokenHash('invite-hash-1', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();
    expect(
      (await repo.getProjectInviteByTokenHash('invite-hash-2', '2026-01-01T00:00:00.000Z'))?.id,
    ).toBe(second.id);

    const accepted = await repo.acceptProjectInvite(
      'invite-hash-2',
      '2026-01-01T00:00:00.000Z',
    );
    expect(accepted?.acceptedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(
      await repo.acceptProjectInvite('invite-hash-2', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();
    expect(
      await repo.acceptProjectInvite('invite-hash-2', '3000-01-01T00:00:00.000Z'),
    ).toBeNull();

    const third = await repo.createProjectInvite({
      projectId: project.id,
      email: 'other@example.com',
      role: 'viewer',
      tokenHash: 'invite-hash-3',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(await repo.revokeProjectInvite(project.id, third.id)).toBe(true);
    expect(await repo.revokeProjectInvite(project.id, third.id)).toBe(false);

    const expired = await repo.createProjectInvite({
      projectId: project.id,
      email: 'late@example.com',
      role: 'viewer',
      tokenHash: 'invite-hash-4',
      expiresAt: '2000-01-01T00:00:00.000Z',
    });
    expect(
      await repo.acceptProjectInvite('invite-hash-4', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();
    expect(expired.expiresAt).toBe('2000-01-01T00:00:00.000Z');

    await repo.deleteProject(project.id);
    expect(await repo.listProjectInvites(project.id)).toEqual([]);
  });

  it('records audit events newest first with paging and project scoping', async () => {
    const repo = new InMemoryRepository();
    const project = await repo.createProject('Audit');
    const other = await repo.createProject('Other');
    await repo.createAuditEvent({
      projectId: project.id,
      actorType: 'user',
      actorId: 'u1',
      actorEmail: 'a@example.com',
      action: 'project.created',
      entityType: 'project',
      entityId: project.id,
      metadata: { name: 'Audit' },
    });
    await repo.createAuditEvent({
      projectId: project.id,
      actorType: 'system',
      action: 'scan.completed',
      metadata: { issues: 3 },
    });
    await repo.createAuditEvent({
      projectId: other.id,
      actorType: 'admin',
      action: 'project.created',
    });

    const events = await repo.listAuditEvents(project.id);
    expect(events.map((event) => event.action)).toEqual(['scan.completed', 'project.created']);
    expect(events[1].actorEmail).toBe('a@example.com');
    expect(events[0].metadata).toEqual({ issues: 3 });
    const page = await repo.listAuditEvents(project.id, { limit: 1, offset: 1 });
    expect(page).toHaveLength(1);
    expect(page[0].action).toBe('project.created');
    expect(await repo.listAuditEvents(other.id)).toHaveLength(1);

    await repo.deleteProject(project.id);
    expect(await repo.listAuditEvents(project.id)).toEqual([]);
  });

  it('stores fixes and reports and cascades deletes', async () => {
    const repo = new InMemoryRepository();
    const project = await repo.createProject('Acme');
    expect(project.brandName).toBeNull();
    expect(project.digestFrequency).toBe('off');
    expect(project.digestLastSentAt).toBeNull();
    const branded = await repo.updateProject(project.id, {
      brandName: 'Acme Agency',
      brandColor: '#112233',
      digestFrequency: 'weekly',
      digestLastSentAt: '2026-01-01T00:00:00.000Z',
    });
    expect(branded?.brandName).toBe('Acme Agency');
    expect(branded?.digestFrequency).toBe('weekly');
    expect(branded?.digestLastSentAt).toBe('2026-01-01T00:00:00.000Z');

    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Main site',
      url: 'https://example.com',
    });
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });
    const [stored] = await repo.listIssues(target.id);

    const fix = await repo.createFix({ issueId: stored.id, ruleId: stored.ruleId });
    expect(fix.status).toBe('proposed');
    const updated = await repo.updateFix(fix.id, {
      status: 'pr_opened',
      prUrl: 'https://github.com/acme/site/pull/1',
    });
    expect(updated?.prUrl).toContain('/pull/1');
    expect((await repo.listFixes(target.id)).length).toBe(1);

    const report = await repo.createReport({
      projectId: project.id,
      targetId: target.id,
      standard: 'WCAG 2.2 AA',
      html: '<h1>Report</h1>',
      shareToken: 'share123',
    });
    expect((await repo.getReport(report.id))?.html).toContain('Report');
    expect((await repo.getReportByShareToken('share123'))?.id).toBe(report.id);

    await repo.deleteTarget(target.id);
    expect(await repo.getTarget(target.id)).toBeNull();
    expect(await repo.listScans(target.id)).toEqual([]);
    expect(await repo.listReports(target.id)).toEqual([]);
    expect(await repo.listFixes(target.id)).toEqual([]);
    expect(await repo.listIssues(target.id)).toEqual([]);
  });
});
