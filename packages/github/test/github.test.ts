import { describe, it, expect } from 'vitest';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import {
  applyFixesToHtmlFiles,
  createGitHubAppClient,
  openFixPullRequest,
  verifyWebhookSignature,
} from '../src/index.js';
import type { GitHubClient } from '../src/index.js';

class FakeGitHubClient implements GitHubClient {
  branches: Record<string, string> = { main: 'base-sha' };
  files: Record<string, { content: string; sha: string }> = {
    'index.html': {
      content:
        '<html lang="en"><head><title>X</title></head><body><img src="a.png"></body></html>',
      sha: 'sha-index',
    },
    'about.txt': { content: 'ignore', sha: 'sha-txt' },
  };
  createdBranches: string[] = [];
  commits: { path: string; content: string; branch: string }[] = [];
  pullRequests: { title: string; body: string; head: string; base: string }[] = [];

  async getBranchHead(): Promise<string> {
    return this.branches.main;
  }

  async listHtmlFiles(): Promise<string[]> {
    return Object.keys(this.files).filter((path) => path.endsWith('.html'));
  }

  async getFile(
    _owner: string,
    _repo: string,
    path: string,
  ): Promise<{ content: string; sha: string } | null> {
    return this.files[path] ?? null;
  }

  async createBranch(_owner: string, _repo: string, branch: string, sha: string): Promise<void> {
    this.branches[branch] = sha;
    this.createdBranches.push(branch);
  }

  async putFile(
    _owner: string,
    _repo: string,
    path: string,
    branch: string,
    content: string,
  ): Promise<void> {
    this.files[path] = { content, sha: `new-${path}` };
    this.commits.push({ path, content, branch });
  }

  async createPullRequest(
    _owner: string,
    _repo: string,
    input: { title: string; body: string; head: string; base: string },
  ): Promise<{ url: string; number: number }> {
    this.pullRequests.push(input);
    return { url: 'https://github.com/acme/site/pull/7', number: 7 };
  }
}

describe('applyFixesToHtmlFiles', () => {
  it('fixes HTML files and skips other files', () => {
    const changes = applyFixesToHtmlFiles({
      'index.html':
        '<html lang="en"><head><title>X</title></head><body><img src="a.png"></body></html>',
      'readme.md': '# hi',
    });

    expect(changes).toHaveLength(1);
    expect(changes[0].path).toBe('index.html');
    expect(changes[0].applied).toEqual(['image-alt']);
    expect(changes[0].after).toContain('alt');
  });

  it('returns no changes when nothing is fixable', () => {
    expect(
      applyFixesToHtmlFiles({
        'ok.html': '<html lang="en"><head><title>X</title></head><body></body></html>',
      }),
    ).toEqual([]);
  });
});

describe('openFixPullRequest', () => {
  it('creates a branch, commits fixed files and opens a pull request', async () => {
    const client = new FakeGitHubClient();
    const result = await openFixPullRequest(client, {
      owner: 'acme',
      repo: 'site',
      baseBranch: 'main',
      branchName: 'accesspatch/fixes-1',
    });

    expect(result).not.toBeNull();
    expect(result?.url).toBe('https://github.com/acme/site/pull/7');
    expect(client.createdBranches).toEqual(['accesspatch/fixes-1']);
    expect(client.commits).toHaveLength(1);
    expect(client.commits[0].branch).toBe('accesspatch/fixes-1');
    expect(client.pullRequests[0]).toMatchObject({
      head: 'accesspatch/fixes-1',
      base: 'main',
    });
  });

  it('returns null when nothing is fixable', async () => {
    const client = new FakeGitHubClient();
    client.files['index.html'] = {
      content: '<html lang="en"><head><title>X</title></head><body></body></html>',
      sha: 'x',
    };

    const result = await openFixPullRequest(client, {
      owner: 'acme',
      repo: 'site',
      baseBranch: 'main',
      branchName: 'b',
    });

    expect(result).toBeNull();
    expect(client.createdBranches).toEqual([]);
  });
});

describe('createGitHubAppClient', () => {
  it('returns a GitHub client without performing network calls', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const client = createGitHubAppClient({
      appId: 1,
      privateKey: pem,
      installationId: 2,
    });

    expect(typeof client.getBranchHead).toBe('function');
    expect(typeof client.listHtmlFiles).toBe('function');
    expect(typeof client.createPullRequest).toBe('function');
  });
});

describe('verifyWebhookSignature', () => {
  it('accepts a valid signature and rejects an invalid one', () => {
    const payload = '{"zen":"keep it logically awesome"}';
    const secret = 'shh';
    const signature = 'sha256=' + createHmac('sha256', secret).update(payload).digest('hex');

    expect(verifyWebhookSignature(payload, signature, secret)).toBe(true);
    expect(verifyWebhookSignature(payload, 'sha256=deadbeef', secret)).toBe(false);
    expect(verifyWebhookSignature(payload, undefined, secret)).toBe(false);
  });
});
