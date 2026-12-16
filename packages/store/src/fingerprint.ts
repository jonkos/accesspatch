import type { Issue } from '@accesspatch/core';

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/** Stable identity of an issue across scans. */
export function fingerprintIssue(issue: Issue): string {
  const raw = [issue.ruleId, issue.wcag, issue.target, issue.message].join('|');
  return `${issue.ruleId}:${fnv1a(raw)}`;
}
