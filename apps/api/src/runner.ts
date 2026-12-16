import { scanHtml } from '@accesspatch/core';
import { scanUrl } from '@accesspatch/scanner';
import type { Issue } from '@accesspatch/core';
import type { Mailer } from './mailer.js';
import { notifyRegression } from './alerts.js';
import type {
  AuditActorType,
  Repository,
  Scan,
  ScanMergeCounts,
  Target,
} from '@accesspatch/store';

export interface ScanActor {
  actorType: AuditActorType;
  actorId?: string | null;
  actorEmail?: string | null;
}

export interface RunScanOptions {
  repo: Repository;
  target: Target;
  render?: boolean;
  actor?: ScanActor;
  mailer?: Mailer;
  publicUrl?: string;
}

export interface RunScanResult {
  scan: Scan;
  counts: ScanMergeCounts;
  issues: Issue[];
}

export async function runScan(options: RunScanOptions): Promise<RunScanResult> {
  const { repo, target, render = false } = options;
  const actor = options.actor ?? { actorType: 'system' as const };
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

    await repo.createAuditEvent({
      projectId: target.projectId,
      ...actor,
      action: 'scan.completed',
      entityType: 'scan',
      entityId: scan.id,
      metadata: {
        targetId: target.id,
        targetName: target.name,
        issues: issues.length,
        created: counts.created,
        updated: counts.updated,
        fixed: counts.fixed,
        regressed: counts.regressed,
      },
    });

    if (options.mailer && counts.regressed > 0) {
      await notifyRegression({
        repo,
        mailer: options.mailer,
        target,
        regressed: counts.regressed,
        publicUrl: options.publicUrl,
      }).catch(() => undefined);
    }

    return { scan, counts, issues };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await repo.updateScan(created.id, {
      status: 'failed',
      error: message,
      finishedAt: new Date().toISOString(),
    });
    await repo
      .createAuditEvent({
        projectId: target.projectId,
        ...actor,
        action: 'scan.failed',
        entityType: 'scan',
        entityId: created.id,
        metadata: { targetId: target.id, targetName: target.name, error: message },
      })
      .catch(() => undefined);
    throw err;
  }
}
