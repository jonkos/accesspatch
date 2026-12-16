export interface GitHubClient {
  /** SHA of the head commit of a branch. */
  getBranchHead(owner: string, repo: string, branch: string): Promise<string>;
  /** Paths of HTML files in the repository at a given ref. */
  listHtmlFiles(owner: string, repo: string, ref: string): Promise<string[]>;
  getFile(
    owner: string,
    repo: string,
    path: string,
    ref: string,
  ): Promise<{ content: string; sha: string } | null>;
  createBranch(owner: string, repo: string, branch: string, sha: string): Promise<void>;
  putFile(
    owner: string,
    repo: string,
    path: string,
    branch: string,
    content: string,
    sha: string | undefined,
    message: string,
  ): Promise<void>;
  createPullRequest(
    owner: string,
    repo: string,
    input: { title: string; body: string; head: string; base: string },
  ): Promise<{ url: string; number: number }>;
}
