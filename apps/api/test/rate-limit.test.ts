import { describe, it, expect } from 'vitest';
import { FixedWindowRateLimiter } from '../src/rate-limit.js';

describe('FixedWindowRateLimiter', () => {
  it('allows up to max then blocks until the window resets', () => {
    const limiter = new FixedWindowRateLimiter({ windowMs: 1000, max: 2 });

    expect(limiter.check('k', 0).allowed).toBe(true);
    expect(limiter.check('k', 100).allowed).toBe(true);

    const blocked = limiter.check('k', 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);

    expect(limiter.check('k', 1000).allowed).toBe(true);
    expect(limiter.check('other', 1000).allowed).toBe(true);
  });
});
