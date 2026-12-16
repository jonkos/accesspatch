#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { scanHtml } from '@accesspatch/core';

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

function printIssues(issues: ReturnType<typeof scanHtml>): void {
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

async function main(): Promise<void> {
  const [command, target, ...flags] = process.argv.slice(2);

  if (command !== 'scan' || !target) {
    console.error('Usage: accesspatch scan <url|file> [--json]');
    process.exit(2);
  }

  const html = await loadHtml(target);
  const issues = scanHtml(html);

  if (flags.includes('--json')) {
    console.log(JSON.stringify(issues, null, 2));
  } else {
    printIssues(issues);
  }

  process.exitCode = issues.length > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
