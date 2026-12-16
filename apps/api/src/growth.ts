import type { Repository } from '@accesspatch/store';

export interface GrowthAnalytics {
  days: number;
  since: string;
  totals: {
    scans: number;
    pageviews: number;
    leads: number;
    conversionRate: number;
  };
  byDay: Array<{ day: string; scans: number; pageviews: number }>;
  topHosts: Array<{ hostname: string; count: number }>;
  topPages: Array<{ path: string; count: number }>;
  recentLeads: Array<{ email: string | null; url: string; createdAt: string }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function buildGrowthAnalytics(
  repo: Repository,
  days: number,
  now: Date = new Date(),
): Promise<GrowthAnalytics> {
  const clampedDays = Math.min(Math.max(Math.trunc(days), 1), 365);
  const since = new Date(now.getTime() - clampedDays * DAY_MS).toISOString();
  const [scans, views] = await Promise.all([
    repo.listPublicScans(since),
    repo.listPageViews(since),
  ]);

  const dayKeys: string[] = [];
  for (let i = clampedDays - 1; i >= 0; i -= 1) {
    dayKeys.push(new Date(now.getTime() - i * DAY_MS).toISOString().slice(0, 10));
  }
  const byDay = new Map(dayKeys.map((day) => [day, { day, scans: 0, pageviews: 0 }]));
  const hostCounts = new Map<string, number>();
  const pageCounts = new Map<string, number>();

  for (const scan of scans) {
    const day = scan.createdAt.slice(0, 10);
    const bucket = byDay.get(day);
    if (bucket) bucket.scans += 1;
    hostCounts.set(scan.hostname, (hostCounts.get(scan.hostname) ?? 0) + 1);
  }
  for (const view of views) {
    const day = view.createdAt.slice(0, 10);
    const bucket = byDay.get(day);
    if (bucket) bucket.pageviews += 1;
    pageCounts.set(view.path, (pageCounts.get(view.path) ?? 0) + 1);
  }

  const leads = scans.filter((scan) => Boolean(scan.leadEmail));
  return {
    days: clampedDays,
    since,
    totals: {
      scans: scans.length,
      pageviews: views.length,
      leads: leads.length,
      conversionRate: scans.length > 0 ? leads.length / scans.length : 0,
    },
    byDay: [...byDay.values()],
    topHosts: [...hostCounts.entries()]
      .map(([hostname, count]) => ({ hostname, count }))
      .sort((a, b) => b.count - a.count || a.hostname.localeCompare(b.hostname))
      .slice(0, 10),
    topPages: [...pageCounts.entries()]
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
      .slice(0, 10),
    recentLeads: leads
      .slice()
      .reverse()
      .slice(0, 50)
      .map((scan) => ({ email: scan.leadEmail, url: scan.url, createdAt: scan.createdAt })),
  };
}
