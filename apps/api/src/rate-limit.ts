export interface RateLimiterOptions {
  windowMs: number;
  max: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

/** Simple in-memory fixed-window rate limiter. */
export class FixedWindowRateLimiter {
  private readonly hits = new Map<string, { start: number; count: number }>();

  constructor(private readonly options: RateLimiterOptions) {}

  check(key: string, now: number = Date.now()): RateLimitResult {
    const entry = this.hits.get(key);
    if (!entry || now - entry.start >= this.options.windowMs) {
      this.hits.set(key, { start: now, count: 1 });
      return { allowed: true };
    }

    if (entry.count >= this.options.max) {
      const retryAfterMs = entry.start + this.options.windowMs - now;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }

    entry.count += 1;
    return { allowed: true };
  }

  reset(): void {
    this.hits.clear();
  }
}
