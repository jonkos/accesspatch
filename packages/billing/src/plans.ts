export const PLAN_LIMITS = {
  free: { targets: 1 },
  pro: { targets: 10 },
  agency: { targets: 100 },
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
