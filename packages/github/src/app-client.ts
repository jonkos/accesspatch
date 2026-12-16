import { Octokit } from 'octokit';
import { createAppAuth } from '@octokit/auth-app';
import type { GitHubClient } from './types.js';
import { createGitHubClient } from './octokit-client.js';

export interface GitHubAppAuthOptions {
  appId: number;
  privateKey: string;
  installationId: number;
}

/**
 * GitHub client authenticated as an App installation. Octokit exchanges the
 * App JWT for a short-lived installation token per request.
 */
export function createGitHubAppClient(options: GitHubAppAuthOptions): GitHubClient {
  const octokit = new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: options.appId,
      privateKey: options.privateKey,
      installationId: options.installationId,
    },
  } as ConstructorParameters<typeof Octokit>[0]);

  return createGitHubClient(octokit);
}
