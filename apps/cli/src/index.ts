#!/usr/bin/env node
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanHtml, fixHtml } from '@accesspatch/core';
import type { Issue } from '@accesspatch/core';

async function loadHtml(target: string): Promise<string> {
  if (existsSync(target)) {
    return readFile(target, 'utf8');
  }
  if (/^https?:\/\//.test(target)) {
    const res = await fetch(target);
    if (!res.ok) throw new Error(`Failed to fetch ${target}: ${res.status}`);
    return res.text();
  }
  throw new Error(`Not a file or URL: ${target}`);
}

function printIssues(issues: Issue[]): void {
  if (issues.length === 0) {
    console.log('No issues found.');
    return;
  }
  console.log(`${issues.length} issue(s) found:\n`);
  for (const issue of issues) {
    console.log(`- [${issue.severity}] ${issue.ruleId} (WCAG ${issue.wcag}): ${issue.message}`);
    console.log(`  target: ${issue.target}`);
  }
}

async function cmdCrawl(url: string, flags: string[]): Promise<void> {
  const json = flags.includes('--json');
  const maxPagesRaw = optionValue(flags, '--max-pages');
  const maxPages = maxPagesRaw ? Number(maxPagesRaw) : undefined;
  if (maxPages !== undefined && (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 50)) {
    throw new Error('--max-pages must be an integer between 1 and 50');
  }
  const { crawlSite } = await import('@accesspatch/scanner');
  const result = await crawlSite(url, { maxPages });

  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `Crawled ${result.pages.length} page(s), found ${result.totalIssues} issue(s)${result.truncated ? ' (more pages available)' : ''}.`,
    );
    for (const page of result.pages) {
      console.log(`\n${page.url}`);
      printIssues(page.issues);
    }
  }
  process.exitCode = result.totalIssues > 0 ? 1 : 0;
}

async function cmdScan(target: string, flags: string[]): Promise<void> {
  const json = flags.includes('--json');
  const render = flags.includes('--render');

  let issues: Issue[];
  if (render) {
    const { scanUrl } = await import('@accesspatch/scanner');
    const url = /^https?:\/\//.test(target) ? target : pathToFileURL(resolve(target)).href;
    issues = await scanUrl(url);
  } else {
    issues = scanHtml(await loadHtml(target));
  }

  if (json) {
    console.log(JSON.stringify(issues, null, 2));
  } else {
    printIssues(issues);
  }
  process.exitCode = issues.length > 0 ? 1 : 0;
}

async function collectHtmlFiles(target: string): Promise<string[]> {
  const info = await stat(target);
  if (info.isFile()) return [target];

  const entries = await readdir(target, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.html'))
    .map((entry) => join(entry.parentPath, entry.name));
}

function optionValue(flags: string[], name: string): string | undefined {
  const index = flags.indexOf(name);
  if (index === -1) return undefined;
  const value = flags[index + 1];
  return value && !value.startsWith('--') ? value : undefined;
}

async function cmdFix(target: string, flags: string[]): Promise<void> {
  const write = flags.includes('--write');
  const context = {
    lang: optionValue(flags, '--lang'),
    title: optionValue(flags, '--title'),
    iframeTitle: optionValue(flags, '--iframe-title'),
  };
  const files = await collectHtmlFiles(target);

  let changedFiles = 0;
  let fixedIssues = 0;

  for (const file of files) {
    const html = await readFile(file, 'utf8');
    const result = fixHtml(html, context);
    if (result.applied.length === 0) continue;

    changedFiles += 1;
    fixedIssues += result.applied.length;
    const rel = relative(process.cwd(), file) || file;
    console.log(`${write ? 'fixed' : 'would fix'} ${rel} (${result.applied.length} issue(s))`);

    if (write) {
      await writeFile(file, result.html, 'utf8');
    }
  }

  if (changedFiles === 0) {
    console.log('No fixable issues found.');
  } else if (write) {
    console.log(`\n${fixedIssues} issue(s) in ${changedFiles} file(s) fixed.`);
  } else {
    console.log(`\n${fixedIssues} issue(s) in ${changedFiles} file(s) fixable. Re-run with --write to apply.`);
  }
}

async function main(): Promise<void> {
  const [command, target, ...flags] = process.argv.slice(2);

  if (!command || !target || (command !== 'scan' && command !== 'fix' && command !== 'crawl')) {
    console.error(
      [
        'Usage:',
        '  accesspatch scan <url|file> [--render] [--json]',
        '  accesspatch crawl <url> [--max-pages N] [--json]',
        '  accesspatch fix <file|dir> [--write] [--lang <code>] [--title <text>] [--iframe-title <text>]',
      ].join('\n'),
    );
    process.exit(2);
  }

  if (command === 'scan') {
    await cmdScan(target, flags);
  } else if (command === 'crawl') {
    await cmdCrawl(target, flags);
  } else {
    await cmdFix(target, flags);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
