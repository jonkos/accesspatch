export const PLAN_LIMITS = {
  free: { targets: 1, scansPerDay: 5, schedules: ['manual'] },
  pro: { targets: 10, scansPerDay: 100, schedules: ['manual', 'weekly', 'daily'] },
  agency: { targets: 100, scansPerDay: 1000, schedules: ['manual', 'weekly', 'daily'] },
} as const;

export type PlanName = keyof typeof PLAN_LIMITS;
export type PaidPlan = 'pro' | 'agency';

export function isPlanName(value: unknown): value is PlanName {
  return value === 'free' || value === 'pro' || value === 'agency';
}

export function isPaidPlan(value: unknown): value is PaidPlan {
  return value === 'pro' || value === 'agency';
}

export function targetLimit(plan: string): number {
  return isPlanName(plan) ? PLAN_LIMITS[plan].targets : PLAN_LIMITS.free.targets;
}

export function scanLimit(plan: string): number {
  return isPlanName(plan) ? PLAN_LIMITS[plan].scansPerDay : PLAN_LIMITS.free.scansPerDay;
}

export function scheduleAllowed(plan: string, schedule: string): boolean {
  const key: PlanName = isPlanName(plan) ? plan : 'free';
  return (PLAN_LIMITS[key].schedules as readonly string[]).includes(schedule);
}
