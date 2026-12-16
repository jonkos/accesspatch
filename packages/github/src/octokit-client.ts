import { Octokit } from 'octokit';
import type { GitHubClient } from './types.js';

function decodeBase64(content: string): string {
  return Buffer.from(content.replace(/\n/g, ''), 'base64').toString('utf8');
}

function encodeBase64(content: string): string {
  return Buffer.from(content, 'utf8').toString('base64');
}

/** Wraps any Octokit instance (token auth, App auth, ...) in the GitHubClient interface. */
export function createGitHubClient(octokit: Octokit): GitHubClient {
  return {
    async getBranchHead(owner, repo, branch) {
      const res = await octokit.rest.repos.getBranch({ owner, repo, branch });
      return res.data.commit.sha;
    },

    async listHtmlFiles(owner, repo, ref) {
      const res = await octokit.rest.git.getTree({
        owner,
        repo,
        tree_sha: ref,
        recursive: '1',
      });
      return res.data.tree
        .filter(
          (entry) =>
            entry.type === 'blob' &&
            typeof entry.path === 'string' &&
            (entry.path.toLowerCase().endsWith('.html') ||
              entry.path.toLowerCase().endsWith('.htm')),
        )
        .map((entry) => entry.path as string)
        .filter(
          (path) =>
            !path.startsWith('node_modules/') &&
            !path.startsWith('dist/') &&
            !path.startsWith('.git/'),
        );
    },

    async getFile(owner, repo, path, ref) {
      const res = await octokit.rest.repos.getContent({ owner, repo, path, ref });
      const data = res.data as { content?: string; sha?: string; type?: string };
      if (
        !data ||
        Array.isArray(data) ||
        data.type !== 'file' ||
        typeof data.content !== 'string'
      ) {
        return null;
      }
      return { content: decodeBase64(data.content), sha: data.sha as string };
    },

    async createBranch(owner, repo, branch, sha) {
      await octokit.rest.git.createRef({
        owner,
        repo,
        ref: `refs/heads/${branch}`,
        sha,
      });
    },

    async putFile(owner, repo, path, branch, content, sha, message) {
      await octokit.rest.repos.createOrUpdateFileContents({
        owner,
        repo,
        path,
        branch,
        message,
        content: encodeBase64(content),
        ...(sha ? { sha } : {}),
      });
    },

    async createPullRequest(owner, repo, input) {
      const res = await octokit.rest.pulls.create({
        owner,
        repo,
        title: input.title,
        body: input.body,
        head: input.head,
        base: input.base,
      });
      return { url: res.data.html_url, number: res.data.number };
    },
  };
}

/** GitHub REST client backed by Octokit with a personal access token. */
export function createOctokitClient(token: string): GitHubClient {
  return createGitHubClient(new Octokit({ auth: token }));
}
