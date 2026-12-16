import { extractLinks, scanHtml, type Issue } from '@accesspatch/core';

export interface CrawlOptions {
  /** Maximum same-origin pages to scan (default 10, maximum 50). */
  maxPages?: number;
  /** Per-request timeout in milliseconds (default 15000). */
  timeoutMs?: number;
  /** Maximum response body size in bytes (default 2 MB). */
  maxBytes?: number;
  fetchImpl?: typeof fetch;
}

export interface CrawlPage {
  url: string;
  issues: Issue[];
}

export interface CrawlResult {
  startUrl: string;
  pages: CrawlPage[];
  totalIssues: number;
  truncated: boolean;
}

/**
 * Crawls same-origin pages from startUrl using static HTML rules. Links are
 * discovered breadth-first and each page is fetched at most once.
 */
export async function crawlSite(
  rawUrl: string,
  options: CrawlOptions = {},
): Promise<CrawlResult> {
  let start: URL;
  try {
    start = new URL(rawUrl);
  } catch {
    throw new Error('Enter a valid URL starting with http:// or https://');
  }
  if (start.protocol !== 'http:' && start.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs can be scanned');
  }
  start.hash = '';

  const maxPages = Math.min(Math.max(Math.trunc(options.maxPages ?? 10), 1), 50);
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 2_000_000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = start.origin;
  const queue: string[] = [start.toString()];
  const seen = new Set<string>(queue);
  const pages: CrawlPage[] = [];

  while (queue.length > 0 && pages.length < maxPages) {
    const url = queue.shift() as string;
    let response: Response;
    try {
      response = await fetchImpl(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'user-agent': 'AccessPatch site crawler (+https://github.com/jonkos/accesspatch)',
        },
      });
    } catch {
      continue;
    }
    if (!response.ok) continue;
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      continue;
    }
    let html: string;
    try {
      html = await response.text();
    } catch {
      continue;
    }
    if (html.length > maxBytes) continue;

    pages.push({ url, issues: scanHtml(html) });
    for (const link of extractLinks(html, url)) {
      if (new URL(link).origin !== origin) continue;
      if (seen.has(link)) continue;
      seen.add(link);
      queue.push(link);
    }
  }

  return {
    startUrl: start.toString(),
    pages,
    totalIssues: pages.reduce((sum, page) => sum + page.issues.length, 0),
    truncated: queue.length > 0,
  };
}
