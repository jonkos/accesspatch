import { strToU8, zipSync } from 'fflate';
import type { AuditEvent, Project, Repository } from '@accesspatch/store';

export interface EvidenceManifest {
  format: 'accesspatch-evidence-pack';
  version: 1;
  generatedAt: string;
  project: {
    id: string;
    name: string;
    plan: Project['plan'];
  };
  counts: {
    targets: number;
    members: number;
    issues: number;
    scans: number;
    fixes: number;
    reports: number;
    auditEvents: number;
  };
  files: string[];
}

export interface EvidencePack {
  filename: string;
  zip: Uint8Array;
  manifest: EvidenceManifest;
}

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'project';
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text =
    typeof value === 'object' && !(value instanceof Date)
      ? JSON.stringify(value)
      : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

export async function collectEvidenceFiles(
  repo: Repository,
  project: Project,
  generatedAt: Date = new Date(),
): Promise<{ files: Record<string, string>; manifest: EvidenceManifest }> {
  const targets = await repo.listTargets(project.id);
  const members = await repo.listProjectMembers(project.id);
  const auditEvents = await repo.listAuditEvents(project.id, { limit: 1000 });

  const issues: Record<string, unknown>[] = [];
  const scans: Record<string, unknown>[] = [];
  const fixes: Record<string, unknown>[] = [];
  const reports: Record<string, unknown>[] = [];
  const files: Record<string, string> = {};

  for (const target of targets) {
    const targetIssues = await repo.listIssues(target.id);
    for (const issue of targetIssues) {
      issues.push({
        targetName: target.name,
        targetUrl: target.url,
        ruleId: issue.ruleId,
        wcag: issue.wcag,
        severity: issue.severity,
        status: issue.status,
        message: issue.message,
        selector: issue.target,
        fixable: issue.fixable,
        createdAt: issue.createdAt,
        updatedAt: issue.updatedAt,
      });
    }

    const targetScans = await repo.listScans(target.id, 1000);
    for (const scan of targetScans) {
      scans.push({
        targetName: target.name,
        scanId: scan.id,
        status: scan.status,
        issueCount: scan.issueCount,
        startedAt: scan.startedAt,
        finishedAt: scan.finishedAt,
        error: scan.error,
      });
    }

    const targetFixes = await repo.listFixes(target.id);
    for (const fix of targetFixes) {
      fixes.push({
        targetName: target.name,
        fixId: fix.id,
        issueId: fix.issueId,
        ruleId: fix.ruleId,
        status: fix.status,
        prUrl: fix.prUrl,
        createdAt: fix.createdAt,
      });
    }

    const targetReports = await repo.listReports(target.id);
    for (const report of targetReports) {
      const file = `reports/${report.id}.html`;
      files[file] = report.html;
      reports.push({
        targetName: target.name,
        reportId: report.id,
        projectId: report.projectId,
        targetId: report.targetId,
        standard: report.standard,
        shareToken: report.shareToken,
        createdAt: report.createdAt,
        file,
      });
    }
  }

  files['targets.csv'] = toCsv(
    ['name', 'url', 'schedule', 'repoOwner', 'repoName', 'branch', 'createdAt'],
    targets.map((target) => [
      target.name,
      target.url,
      target.schedule,
      target.repoOwner,
      target.repoName,
      target.branch,
      target.createdAt,
    ]),
  );
  files['issues.csv'] = toCsv(
    [
      'targetName',
      'targetUrl',
      'ruleId',
      'wcag',
      'severity',
      'status',
      'message',
      'selector',
      'fixable',
      'createdAt',
      'updatedAt',
    ],
    issues.map((issue) => [
      issue.targetName,
      issue.targetUrl,
      issue.ruleId,
      issue.wcag,
      issue.severity,
      issue.status,
      issue.message,
      issue.selector,
      issue.fixable,
      issue.createdAt,
      issue.updatedAt,
    ]),
  );
  files['issues.json'] = JSON.stringify(issues, null, 2);
  files['scans.csv'] = toCsv(
    ['targetName', 'scanId', 'status', 'issueCount', 'startedAt', 'finishedAt', 'error'],
    scans.map((scan) => [
      scan.targetName,
      scan.scanId,
      scan.status,
      scan.issueCount,
      scan.startedAt,
      scan.finishedAt,
      scan.error,
    ]),
  );
  files['fixes.csv'] = toCsv(
    ['targetName', 'fixId', 'issueId', 'ruleId', 'status', 'prUrl', 'createdAt'],
    fixes.map((fix) => [
      fix.targetName,
      fix.fixId,
      fix.issueId,
      fix.ruleId,
      fix.status,
      fix.prUrl,
      fix.createdAt,
    ]),
  );
  files['audit-log.csv'] = toCsv(
    ['createdAt', 'actorType', 'actorEmail', 'action', 'entityType', 'entityId', 'metadata'],
    auditEvents.map((event: AuditEvent) => [
      event.createdAt,
      event.actorType,
      event.actorEmail,
      event.action,
      event.entityType,
      event.entityId,
      event.metadata,
    ]),
  );
  files['audit-log.json'] = JSON.stringify(auditEvents, null, 2);
  files['reports.csv'] = toCsv(
    ['targetName', 'reportId', 'standard', 'shareToken', 'createdAt', 'file'],
    reports.map((report) => [
      report.targetName,
      report.reportId,
      report.standard,
      report.shareToken,
      report.createdAt,
      report.file,
    ]),
  );
  files['reports.json'] = JSON.stringify(reports, null, 2);

  const projectDocument = {
    ...project,
    targets,
    members: members.map((member) => ({
      email: member.email,
      name: member.name,
      role: member.role,
      createdAt: member.createdAt,
    })),
  };
  files['project.json'] = JSON.stringify(projectDocument, null, 2);

  const manifest: EvidenceManifest = {
    format: 'accesspatch-evidence-pack',
    version: 1,
    generatedAt: generatedAt.toISOString(),
    project: { id: project.id, name: project.name, plan: project.plan },
    counts: {
      targets: targets.length,
      members: members.length,
      issues: issues.length,
      scans: scans.length,
      fixes: fixes.length,
      reports: reports.length,
      auditEvents: auditEvents.length,
    },
    files: Object.keys(files).sort(),
  };
  files['manifest.json'] = JSON.stringify(manifest, null, 2);

  return { files, manifest };
}

export function packEvidenceZip(files: Record<string, string>): Uint8Array {
  const archive: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) {
    archive[name] = strToU8(content);
  }
  return zipSync(archive, { level: 6 });
}

export async function buildEvidencePack(
  repo: Repository,
  project: Project,
  generatedAt: Date = new Date(),
): Promise<EvidencePack> {
  const { files, manifest } = await collectEvidenceFiles(repo, project, generatedAt);
  return {
    filename: `accesspatch-evidence-${slugify(project.name)}-${generatedAt
      .toISOString()
      .slice(0, 10)}.zip`,
    zip: packEvidenceZip(files),
    manifest,
  };
}
