import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHmac } from 'node:crypto';
import { InMemoryRepository } from '@accesspatch/store';
import type { Issue } from '@accesspatch/core';
import type { GitHubClient } from '@accesspatch/github';
import { buildApp } from '../src/app.js';

class FakeClient implements GitHubClient {
  files: Record<string, { content: string; sha: string }> = {
    'index.html': {
      content:
        '<html lang="en"><head><title>X</title></head><body><img src="a.png"></body></html>',
      sha: 'sha-index',
    },
  };

  async getBranchHead(): Promise<string> {
    return 'base-sha';
  }

  async listHtmlFiles(): Promise<string[]> {
    return Object.keys(this.files);
  }

  async getFile(
    _owner: string,
    _repo: string,
    path: string,
  ): Promise<{ content: string; sha: string } | null> {
    return this.files[path] ?? null;
  }

  async createBranch(): Promise<void> {}

  async putFile(
    _owner: string,
    _repo: string,
    path: string,
    _branch: string,
    content: string,
  ): Promise<void> {
    this.files[path] = { content, sha: 'new' };
  }

  async createPullRequest(): Promise<{ url: string; number: number }> {
    return { url: 'https://github.com/acme/site/pull/7', number: 7 };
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

describe('GitHub integration', () => {
  let app: FastifyInstance;
  let repo: InMemoryRepository;
  const auth = { authorization: 'Bearer secret' };

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'secret',
      webDir: null,
      githubClient: new FakeClient(),
      githubWebhookSecret: 'whsecret',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('opens a pull request for a target repo and records fixes', async () => {
    const project = await repo.createProject('Acme');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Site',
      url: 'https://example.com',
      repoOwner: 'acme',
      repoName: 'site',
    });
    const scan = await repo.createScan(target.id);
    await repo.applyScanResult({ scanId: scan.id, targetId: target.id, issues: [imageIssue] });

    const res = await app.inject({
      method: 'POST',
      url: `/api/targets/${target.id}/pull-request`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.pullRequest.url).toBe('https://github.com/acme/site/pull/7');
    expect(body.fixesRecorded).toBe(1);

    const fixes = await repo.listFixes(target.id);
    expect(fixes[0].status).toBe('pr_opened');
    expect(fixes[0].prUrl).toContain('/pull/7');
  });

  it('accepts a signed webhook and rejects an unsigned one', async () => {
    const payload = JSON.stringify({ zen: 'ok' });
    const signature =
      'sha256=' + createHmac('sha256', 'whsecret').update(payload).digest('hex');

    const ok = await app.inject({
      method: 'POST',
      url: '/api/github/webhook',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'ping',
        'x-hub-signature-256': signature,
      },
      payload,
    });
    expect(ok.statusCode).toBe(200);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/github/webhook',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'ping',
        'x-hub-signature-256': 'sha256=bad',
      },
      payload,
    });
    expect(bad.statusCode).toBe(401);
  });
});
