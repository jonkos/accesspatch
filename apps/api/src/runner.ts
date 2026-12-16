import { scanHtml } from '@accesspatch/core';
import { scanUrl } from '@accesspatch/scanner';
import type { Issue } from '@accesspatch/core';
import type { Repository, Scan, ScanMergeCounts, Target } from '@accesspatch/store';

export interface RunScanOptions {
  repo: Repository;
  target: Target;
  render?: boolean;
}

export interface RunScanResult {
  scan: Scan;
  counts: ScanMergeCounts;
  issues: Issue[];
}

export async function runScan(options: RunScanOptions): Promise<RunScanResult> {
  const { repo, target, render = false } = options;
  const created = await repo.createScan(target.id);
  await repo.updateScan(created.id, { status: 'running' });

  try {
    let issues: Issue[];
    if (render) {
      issues = await scanUrl(target.url);
    } else {
      const response = await fetch(target.url);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${target.url}: ${response.status}`);
      }
      issues = scanHtml(await response.text());
    }

    const counts = await repo.applyScanResult({
      scanId: created.id,
      targetId: target.id,
      issues,
    });
    const scan = (await repo.updateScan(created.id, {
      status: 'done',
      issueCount: issues.length,
      finishedAt: new Date().toISOString(),
    })) as Scan;

    return { scan, counts, issues };
  } catch (err) {
    await repo.updateScan(created.id, {
      status: 'failed',
      error: err instanceof Error ? err.message : String(err),
      finishedAt: new Date().toISOString(),
    });
    throw err;
  }
}
