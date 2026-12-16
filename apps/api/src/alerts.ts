import type { Repository, Target } from '@accesspatch/store';
import type { Mailer } from './mailer.js';
import { regressionAlertEmail } from './mailer.js';

export interface NotifyRegressionOptions {
  repo: Repository;
  mailer: Mailer;
  target: Target;
  regressed: number;
  publicUrl?: string;
  log?: { error(obj: unknown, message?: string): void };
}

/** Emails project members when a scan finds one or more regressed issues. */
export async function notifyRegression(options: NotifyRegressionOptions): Promise<number> {
  if (options.regressed <= 0) return 0;
  const [project, members] = await Promise.all([
    options.repo.getProject(options.target.projectId),
    options.repo.listProjectMembers(options.target.projectId),
  ]);
  if (members.length === 0) return 0;

  const base = (options.publicUrl ?? 'http://localhost:8080').replace(/\/+$/, '');
  let sent = 0;
  for (const member of members) {
    try {
      await options.mailer.send(
        regressionAlertEmail({
          to: member.email,
          projectName: project?.name ?? 'AccessPatch project',
          targetName: options.target.name,
          targetUrl: options.target.url,
          regressed: options.regressed,
          dashboardUrl: `${base}/`,
        }),
      );
      sent += 1;
    } catch (err) {
      options.log?.error({ err }, 'Failed to send regression alert email');
    }
  }
  return sent;
}
