import type { Issue } from '@accesspatch/core';
import type { IssueRecord, IssueStatus } from './types.js';
import { fingerprintIssue } from './fingerprint.js';

export type NewIssueRecord = Omit<IssueRecord, 'id'>;

export interface MergeInput {
  scanId: string;
  targetId: string;
  now: string;
  issues: Issue[];
}

export interface MergeResult {
  toCreate: NewIssueRecord[];
  toUpdate: IssueRecord[];
  toFix: IssueRecord[];
  newRegressions: number;
}

/**
 * Compares the issues found in a scan with the issues already stored for a
 * target:
 * - newly seen -> create (open)
 * - still seen -> update and keep open (or mark regressed if it was fixed)
 * - previously open but now missing -> mark fixed
 */
export function mergeIssues(existing: IssueRecord[], input: MergeInput): MergeResult {
  const byFingerprint = new Map(existing.map((issue) => [issue.fingerprint, issue]));
  const seen = new Set<string>();
  const toCreate: NewIssueRecord[] = [];
  const toUpdate: IssueRecord[] = [];
  let newRegressions = 0;

  for (const issue of input.issues) {
    const fingerprint = fingerprintIssue(issue);
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);

    const previous = byFingerprint.get(fingerprint);
    if (!previous) {
      toCreate.push({
        targetId: input.targetId,
        scanId: input.scanId,
        fingerprint,
        ruleId: issue.ruleId,
        wcag: issue.wcag,
        severity: issue.severity,
        message: issue.message,
        target: issue.target,
        html: issue.html ?? null,
        fixable: issue.fixable,
        status: 'open',
        firstSeenScanId: input.scanId,
        lastSeenScanId: input.scanId,
        createdAt: input.now,
        updatedAt: input.now,
      });
      continue;
    }

    let status: IssueStatus = previous.status;
    if (previous.status === 'fixed') {
      status = 'regressed';
      newRegressions += 1;
    } else if (previous.status === 'regressed') {
      status = 'regressed';
    }

    toUpdate.push({
      ...previous,
      status,
      lastSeenScanId: input.scanId,
      updatedAt: input.now,
    });
  }

  const toFix: IssueRecord[] = [];
  for (const previous of existing) {
    if (seen.has(previous.fingerprint)) continue;
    if (previous.status === 'open' || previous.status === 'regressed') {
      toFix.push({ ...previous, status: 'fixed', updatedAt: input.now });
    }
  }

  return { toCreate, toUpdate, toFix, newRegressions };
}
