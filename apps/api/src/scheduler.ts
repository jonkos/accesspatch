import type { Repository, Target } from '@accesspatch/store';
import { scheduleAllowed } from '@accesspatch/billing';
import { runScan } from './runner.js';
import type { Mailer } from './mailer.js';

const INTERVALS_MS: Record<string, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

export function isDue(
  target: Target,
  lastScanAt: string | null,
  now: Date = new Date(),
): boolean {
  const interval = INTERVALS_MS[target.schedule];
  if (!interval) return false;
  if (!lastScanAt) return true;
  return now.getTime() - new Date(lastScanAt).getTime() >= interval;
}

export interface SchedulerOptions {
  repo: Repository;
  render?: boolean;
  now?: () => Date;
  mailer?: Mailer;
  publicUrl?: string;
}

export class Scheduler {
  private readonly running = new Set<string>();

  constructor(private readonly options: SchedulerOptions) {}

  /** Scans every target whose schedule is due and returns the scanned target ids. */
  async tick(): Promise<string[]> {
    const { repo, render = false, mailer, publicUrl } = this.options;
    const now = this.options.now ? this.options.now() : new Date();
    const targets = await repo.listTargets();
    const scanned: string[] = [];

    for (const target of targets) {
      if (this.running.has(target.id)) continue;

      const project = await repo.getProject(target.projectId);
      const plan = project?.plan ?? 'free';
      if (!scheduleAllowed(plan, target.schedule)) continue;

      const [latest] = await repo.listScans(target.id, 1);
      if (!isDue(target, latest?.startedAt ?? null, now)) continue;

      this.running.add(target.id);
      try {
        await runScan({ repo, target, render, mailer, publicUrl });
        scanned.push(target.id);
      } catch {
        // The failed scan is recorded on the scan row; keep processing others.
      } finally {
        this.running.delete(target.id);
      }
    }

    return scanned;
  }

  start(intervalMs = 60_000): NodeJS.Timeout {
    const timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    timer.unref();
    return timer;
  }
}
