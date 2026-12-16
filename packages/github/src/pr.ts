import type { FixContext } from '@accesspatch/core';
import type { GitHubClient } from './types.js';
import { applyFixesToHtmlFiles, type FileChange } from './apply.js';

export interface OpenFixPrInput {
  owner: string;
  repo: string;
  baseBranch: string;
  branchName: string;
  title?: string;
  body?: string;
  context?: FixContext;
  fileFilter?: (path: string) => boolean;
}

export interface OpenFixPrResult {
  url: string;
  number: number;
  branch: string;
  changes: FileChange[];
}

/**
 * Finds fixable HTML files in a repository, commits the fixes to a new branch
 * and opens a pull request. Returns null when nothing is fixable.
 */
export async function openFixPullRequest(
  client: GitHubClient,
  input: OpenFixPrInput,
): Promise<OpenFixPrResult | null> {
  const { owner, repo, baseBranch, branchName } = input;
  const baseSha = await client.getBranchHead(owner, repo, baseBranch);
  const paths = await client.listHtmlFiles(owner, repo, baseSha);

  const files: Record<string, string> = {};
  for (const path of paths) {
    if (input.fileFilter && !input.fileFilter(path)) continue;
    const file = await client.getFile(owner, repo, path, baseSha);
    if (file) files[path] = file.content;
  }

  const changes = applyFixesToHtmlFiles(files, input.context ?? {});
  if (changes.length === 0) return null;

  await client.createBranch(owner, repo, branchName, baseSha);

  for (const change of changes) {
    const current = await client.getFile(owner, repo, change.path, baseSha);
    await client.putFile(
      owner,
      repo,
      change.path,
      branchName,
      change.after,
      current?.sha,
      `AccessPatch: fix ${change.applied.join(', ')} in ${change.path}`,
    );
  }

  const title = input.title ?? 'AccessPatch: automated accessibility fixes';
  const body =
    input.body ?? changes.map((change) => `- ${change.path}: ${change.applied.join(', ')}`).join('\n');

  const pr = await client.createPullRequest(owner, repo, {
    title,
    body,
    head: branchName,
    base: baseBranch,
  });

  return { url: pr.url, number: pr.number, branch: branchName, changes };
}
