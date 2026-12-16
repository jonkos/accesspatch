import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Issue } from '@accesspatch/core';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';
import type { MailMessage } from '../src/mailer.js';
import { sendDueDigests } from '../src/digest.js';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

const imageIssue: Issue = {
  ruleId: 'image-alt',
  wcag: '1.1.1',
  severity: 'critical',
  message: 'Image is missing an alt attribute.',
  target: 'img.hero',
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

describe('Email digests', () => {
  let repo: InMemoryRepository;
  let app: FastifyInstance;
  const sent: MailMessage[] = [];
  const mailer = {
    send: async (message: MailMessage) => {
      sent.push(message);
    },
  };

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'admin-token',
      webDir: null,
      publicUrl: 'https://app.example.com',
      mailer,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('configures digest preferences and sends a summary of issue changes', async () => {
    const owner = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'digest-owner@example.com', password: 'password123', name: 'Owner' },
      })
    ).json();
    const project = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: bearer(owner.token),
        payload: { name: 'Digest project' },
      })
    ).json();
    expect(project.digestFrequency).toBe('off');
    const target = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/targets`,
        headers: bearer(owner.token),
        payload: { name: 'Storefront', url: 'https://shop.example.com' },
      })
    ).json();

    const scan1 = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan1.id, targetId: target.id, issues: [imageIssue, langIssue] });
    const scan2 = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan2.id, targetId: target.id, issues: [imageIssue] });
    const scan3 = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan3.id, targetId: target.id, issues: [imageIssue, langIssue] });

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: bearer(owner.token),
      payload: { digestFrequency: 'daily' },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().digestFrequency).toBe('daily');

    const manual = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/digest`,
      headers: bearer(owner.token),
    });
    expect(manual.statusCode).toBe(200);
    expect(manual.json().sent).toBe(1);
    expect(manual.json().failed).toBe(0);
    expect(manual.json().summary).toMatchObject({
      projectId: project.id,
      projectName: 'Digest project',
      totalOpen: 1,
      totalNew: 2,
      totalFixed: 0,
      totalRegressed: 1,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('digest-owner@example.com');
    expect(sent[0].subject).toContain('Digest project');
    expect(sent[0].text).toContain('2 new, 0 fixed, 1 regressed, 1 open');
    expect(sent[0].text).toContain('Storefront (https://shop.example.com)');
    expect(sent[0].text).toContain('https://app.example.com/');

    const edited = (await repo.getProject(project.id))!;
    expect(edited.digestLastSentAt).toBeTruthy();
    expect(edited.digestFrequency).toBe('daily');

    const audit = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/audit?limit=100`,
      headers: bearer(owner.token),
    });
    const actions = new Set(audit.json().map((event: { action: string }) => event.action));
    expect(actions.has('digest.sent')).toBe(true);

    const editor = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'digest-editor@example.com', password: 'password123' },
      })
    ).json();
    await repo.addProjectMember(project.id, editor.user.id, 'editor');
    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/digest`,
      headers: bearer(editor.token),
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('sends scheduled digests only when due and when there is activity', async () => {
    sent.length = 0;
    const project = await repo.createProject('Scheduled digest');
    const owner = await repo.createUser({
      email: 'scheduled-owner@example.com',
      passwordHash: 'hash',
    });
    await repo.addProjectMember(project.id, owner.id, 'owner');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Main',
      url: 'https://main.example.com',
    });
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });
    await repo.updateProject(project.id, { digestFrequency: 'daily' });

    const now = new Date();
    const first = await sendDueDigests({
      repo,
      mailer,
      publicUrl: 'https://app.example.com',
      now,
    });
    expect(first).toEqual({ projects: 2, sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('scheduled-owner@example.com');

    const duplicate = await sendDueDigests({
      repo,
      mailer,
      publicUrl: 'https://app.example.com',
      now: new Date(now.getTime() + 60 * 60 * 1000),
    });
    expect(duplicate.sent).toBe(0);
    expect(sent).toHaveLength(1);

    await repo.updateProject(project.id, {
      digestLastSentAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      digestFrequency: 'weekly',
    });
    const weeklyNotDue = await sendDueDigests({
      repo,
      mailer,
      publicUrl: 'https://app.example.com',
      now,
    });
    expect(weeklyNotDue.sent).toBe(0);

    await repo.updateProject(project.id, {
      digestFrequency: 'daily',
      digestLastSentAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const scan2 = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan2.id, targetId: target.id, issues: [langIssue] });
    const second = await sendDueDigests({
      repo,
      mailer,
      publicUrl: 'https://app.example.com',
      now,
    });
    expect(second.sent).toBe(1);
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain('2 new, 1 fixed');
  });
});
