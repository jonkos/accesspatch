import type { DigestFrequency, Project, Repository } from '@accesspatch/store';
import { digestEmail, type DigestTargetLine, type Mailer } from './mailer.js';

export const DAY_MS = 24 * 60 * 60 * 1000;

export interface DigestSummary {
  projectId: string;
  projectName: string;
  frequency: DigestFrequency;
  since: string;
  targets: DigestTargetLine[];
  totalOpen: number;
  totalNew: number;
  totalFixed: number;
  totalRegressed: number;
}

export interface SendProjectDigestOptions {
  repo: Repository;
  mailer: Mailer;
  project: Project;
  now?: Date;
  force?: boolean;
  publicUrl?: string;
}

export interface SendProjectDigestResult {
  sent: number;
  failed: number;
  summary: DigestSummary;
  skipped?: 'off' | 'not-due' | 'no-changes' | 'no-recipients';
}

function intervalFor(frequency: DigestFrequency): number {
  return frequency === 'weekly' ? 7 * DAY_MS : DAY_MS;
}

export async function buildDigestSummary(
  repo: Repository,
  project: Project,
  now: Date = new Date(),
): Promise<DigestSummary> {
  const since =
    project.digestLastSentAt ??
    new Date(now.getTime() - intervalFor(project.digestFrequency)).toISOString();
  const sinceMs = new Date(since).getTime();
  const targets = await repo.listTargets(project.id);
  const lines: DigestTargetLine[] = [];

  for (const target of targets) {
    const issues = await repo.listIssues(target.id);
    const openIssues = issues.filter((issue) => issue.status === 'open').length;
    const newIssues = issues.filter(
      (issue) => new Date(issue.createdAt).getTime() >= sinceMs,
    ).length;
    const fixedIssues = issues.filter(
      (issue) =>
        issue.status === 'fixed' && new Date(issue.updatedAt).getTime() >= sinceMs,
    ).length;
    const regressedIssues = issues.filter(
      (issue) =>
        issue.status === 'regressed' && new Date(issue.updatedAt).getTime() >= sinceMs,
    ).length;
    lines.push({
      targetName: target.name,
      targetUrl: target.url,
      openIssues,
      newIssues,
      fixedIssues,
      regressedIssues,
    });
  }

  return {
    projectId: project.id,
    projectName: project.name,
    frequency: project.digestFrequency,
    since,
    targets: lines,
    totalOpen: lines.reduce((sum, line) => sum + line.openIssues, 0),
    totalNew: lines.reduce((sum, line) => sum + line.newIssues, 0),
    totalFixed: lines.reduce((sum, line) => sum + line.fixedIssues, 0),
    totalRegressed: lines.reduce((sum, line) => sum + line.regressedIssues, 0),
  };
}

export async function sendProjectDigest(
  options: SendProjectDigestOptions,
): Promise<SendProjectDigestResult> {
  const { repo, mailer, project } = options;
  const now = options.now ?? new Date();
  const summary = await buildDigestSummary(repo, project, now);

  if (!options.force && project.digestFrequency === 'off') {
    return { sent: 0, failed: 0, summary, skipped: 'off' };
  }

  if (
    !options.force &&
    project.digestLastSentAt &&
    now.getTime() - new Date(project.digestLastSentAt).getTime() <
      intervalFor(project.digestFrequency)
  ) {
    return { sent: 0, failed: 0, summary, skipped: 'not-due' };
  }

  const hasChanges = summary.totalNew + summary.totalFixed + summary.totalRegressed > 0;
  if (!options.force && !hasChanges) {
    await repo.updateProject(project.id, { digestLastSentAt: now.toISOString() });
    return { sent: 0, failed: 0, summary, skipped: 'no-changes' };
  }

  const members = await repo.listProjectMembers(project.id);
  if (members.length === 0) {
    await repo.updateProject(project.id, { digestLastSentAt: now.toISOString() });
    return { sent: 0, failed: 0, summary, skipped: 'no-recipients' };
  }

  const base = (options.publicUrl ?? 'http://localhost:8080').replace(/\/+$/, '');
  const frequencyLabel = project.digestFrequency === 'off' ? 'manual' : project.digestFrequency;
  let sent = 0;
  let failed = 0;
  for (const member of members) {
    try {
      await mailer.send(
        digestEmail({
          to: member.email,
          projectName: project.name,
          frequency: frequencyLabel,
          since: summary.since,
          targets: summary.targets,
          totalOpen: summary.totalOpen,
          totalNew: summary.totalNew,
          totalFixed: summary.totalFixed,
          totalRegressed: summary.totalRegressed,
          dashboardUrl: `${base}/`,
        }),
      );
      sent += 1;
    } catch {
      failed += 1;
    }
  }

  if (sent > 0) {
    await repo.updateProject(project.id, { digestLastSentAt: now.toISOString() });
  }
  return { sent, failed, summary };
}

export interface SendDueDigestsOptions {
  repo: Repository;
  mailer: Mailer;
  publicUrl?: string;
  now?: Date;
}

export async function sendDueDigests(
  options: SendDueDigestsOptions,
): Promise<{ projects: number; sent: number; failed: number }> {
  const now = options.now ?? new Date();
  const projects = await options.repo.listProjects();
  let sent = 0;
  let failed = 0;
  let eligible = 0;

  for (const project of projects) {
    if (project.digestFrequency === 'off') continue;
    eligible += 1;
    try {
      const result = await sendProjectDigest({
        repo: options.repo,
        mailer: options.mailer,
        project,
        now,
        publicUrl: options.publicUrl,
      });
      sent += result.sent;
      failed += result.failed;
    } catch {
      failed += 1;
    }
  }

  return { projects: eligible, sent, failed };
}

export class DigestScheduler {
  constructor(private readonly options: SendDueDigestsOptions) {}

  async tick(now: Date = new Date()): Promise<{ projects: number; sent: number; failed: number }> {
    return sendDueDigests({ ...this.options, now });
  }

  start(intervalMs = 60_000): NodeJS.Timeout {
    const timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    timer.unref();
    return timer;
  }
}
