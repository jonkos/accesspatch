import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import type { Issue, Severity } from '@accesspatch/core';

const require = createRequire(import.meta.url);

export interface ScanUrlOptions {
  /** Navigation timeout in milliseconds (default 30000). */
  timeoutMs?: number;
  /** Playwright waitUntil value (default "load"). */
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle';
}

interface AxeNode {
  target: string[];
  html?: string;
  failureSummary?: string;
}

interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  description: string;
  tags: string[];
  nodes: AxeNode[];
}

interface AxeResults {
  violations: AxeViolation[];
}

/** Rules that AccessPatch knows how to fix in source. */
const FIXABLE_RULES = new Set(['image-alt']);

function mapImpact(impact: string | null): Severity {
  switch (impact) {
    case 'critical':
      return 'critical';
    case 'serious':
      return 'serious';
    case 'moderate':
      return 'moderate';
    default:
      return 'minor';
  }
}

function wcagFromTags(tags: string[]): string {
  const tag = tags.find((t) => /^wcag\d{3,4}$/.test(t));
  if (!tag) return 'n/a';
  const digits = tag.replace('wcag', '');
  if (digits.length === 3) return digits.split('').join('.');
  if (digits.length === 4) return `${digits[0]}.${digits[1]}.${digits.slice(2)}`;
  return tag;
}

/**
 * Renders a URL in headless Chromium and runs axe-core.
 * Returns issues with ruleId prefixed with "axe:".
 */
export { crawlSite, type CrawlOptions, type CrawlPage, type CrawlResult } from './crawl.js';

export async function scanUrl(url: string, options: ScanUrlOptions = {}): Promise<Issue[]> {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (err) {
    throw new Error(
      'Could not launch Chromium. Install it once with: pnpm --filter @accesspatch/scanner exec playwright install chromium',
      { cause: err },
    );
  }

  try {
    const page = await browser.newPage();
    await page.goto(url, {
      waitUntil: options.waitUntil ?? 'load',
      timeout: options.timeoutMs ?? 30000,
    });

    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });

    const results = await page.evaluate(async () => {
      const axe = (
        window as unknown as {
          axe: { run: (doc: Document, opts?: unknown) => Promise<AxeResults> };
        }
      ).axe;
      return axe.run(document, { resultTypes: ['violations'] });
    });

    const issues: Issue[] = [];
    for (const violation of results.violations) {
      for (const node of violation.nodes) {
        issues.push({
          ruleId: `axe:${violation.id}`,
          wcag: wcagFromTags(violation.tags),
          severity: mapImpact(violation.impact),
          message: violation.help,
          target: node.target?.join(' >> ') || violation.id,
          html: node.html?.slice(0, 160),
          fixable: FIXABLE_RULES.has(violation.id),
        });
      }
    }
    return issues;
  } finally {
    await browser.close();
  }
}
