import {
  fixHtml,
  fixerCatalog,
  rules,
  scanHtml,
  type FixContext,
  type Issue,
  type Severity,
} from '@accesspatch/core';
import { crawlSite, scanUrl } from '@accesspatch/scanner';

export interface IssueSummary {
  total: number;
  fixable: number;
  bySeverity: Record<Severity, number>;
}

export interface RuleInfo {
  id: string;
  wcag: string;
  severity: Severity;
  description: string;
  fixable: boolean;
}

export interface FixerInfo {
  id: string;
  confidence: string;
  ruleId: string;
  description: string | null;
  wcag: string | null;
  fixable: boolean;
}

export interface ScanResult {
  issues: Issue[];
  summary: IssueSummary;
}

export interface UrlScanResult extends ScanResult {
  url: string;
  mode: 'static' | 'render';
}

export interface FixToolResult {
  html: string;
  applied: string[];
  remainingIssues: Issue[];
  remaining: IssueSummary;
}

const MAX_BYTES = 2_000_000;

export function summarizeIssues(issues: Issue[]): IssueSummary {
  const bySeverity: Record<Severity, number> = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  for (const issue of issues) bySeverity[issue.severity] += 1;
  return {
    total: issues.length,
    fixable: issues.filter((issue) => issue.fixable).length,
    bySeverity,
  };
}

export function scanHtmlForAgent(html: string): ScanResult {
  const issues = scanHtml(html);
  return { issues, summary: summarizeIssues(issues) };
}

async function fetchHtml(url: string, timeoutMs: number): Promise<{ url: string; html: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Enter a valid URL starting with http:// or https://');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs can be scanned');
  }

  let response: Response;
  try {
    response = await fetch(parsed, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'user-agent': 'AccessPatch MCP scanner (+https://github.com/jonkos/accesspatch)',
      },
    });
  } catch (err) {
    throw new Error(
      `Could not fetch ${url}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!response.ok) {
    throw new Error(`The site responded with HTTP ${response.status}`);
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (
    contentType &&
    !contentType.includes('text/html') &&
    !contentType.includes('application/xhtml+xml')
  ) {
    throw new Error('That URL does not return an HTML page');
  }
  if (!response.body) return { url: response.url || parsed.toString(), html: '' };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new Error('Page is too large to scan');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return {
    url: response.url || parsed.toString(),
    html: new TextDecoder().decode(Buffer.concat(chunks)),
  };
}

export interface SitePageResult extends ScanResult {
  url: string;
}

export interface SiteScanResult {
  startUrl: string;
  pages: SitePageResult[];
  totalIssues: number;
  truncated: boolean;
  summary: IssueSummary;
}

export async function scanSiteForAgent(
  url: string,
  options: { maxPages?: number; timeoutMs?: number } = {},
): Promise<SiteScanResult> {
  const crawled = await crawlSite(url, {
    maxPages: options.maxPages,
    timeoutMs: options.timeoutMs,
  });
  const pages = crawled.pages.map((page) => ({
    url: page.url,
    issues: page.issues,
    summary: summarizeIssues(page.issues),
  }));
  const allIssues = pages.flatMap((page) => page.issues);
  return {
    startUrl: crawled.startUrl,
    pages,
    totalIssues: allIssues.length,
    truncated: crawled.truncated,
    summary: summarizeIssues(allIssues),
  };
}

export async function scanUrlForAgent(
  url: string,
  options: { render?: boolean; timeoutMs?: number } = {},
): Promise<UrlScanResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (options.render) {
    const issues = await scanUrl(url, { timeoutMs });
    return { url, mode: 'render', issues, summary: summarizeIssues(issues) };
  }
  const fetched = await fetchHtml(url, timeoutMs);
  const issues = scanHtml(fetched.html);
  return { url: fetched.url, mode: 'static', issues, summary: summarizeIssues(issues) };
}

export function fixHtmlForAgent(
  html: string,
  context: FixContext = {},
): FixToolResult {
  const result = fixHtml(html, context);
  const remainingIssues = scanHtml(result.html);
  return {
    html: result.html,
    applied: result.applied,
    remainingIssues,
    remaining: summarizeIssues(remainingIssues),
  };
}

export function listRulesForAgent(): RuleInfo[] {
  return rules.map((rule) => ({
    id: rule.id,
    wcag: rule.wcag,
    severity: rule.severity,
    description: rule.description,
    fixable: rule.fixable,
  }));
}

export function listFixesForAgent(): FixerInfo[] {
  const rulesById = new Map(rules.map((rule) => [rule.id, rule]));
  return fixerCatalog().map((fixer) => {
    const rule = rulesById.get(fixer.id);
    return {
      id: fixer.id,
      confidence: fixer.confidence,
      ruleId: fixer.id,
      description: rule?.description ?? null,
      wcag: rule?.wcag ?? null,
      fixable: rule?.fixable ?? true,
    };
  });
}
