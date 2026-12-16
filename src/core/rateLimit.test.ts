import { describe, expect, it } from 'vitest';
import { createRateLimiter, rateLimitMessage } from './rateLimit.js';

describe('createRateLimiter', () => {
  function setup(max = 2, windowMs = 10_000) {
    const clock = { now: 0 };
    return { clock, limiter: createRateLimiter({ max, windowMs, now: () => clock.now }) };
  }

  it('allows a burst up to the limit, then says how long to wait', () => {
    const { clock, limiter } = setup();
    expect(limiter.take('u1')).toBe(0);
    clock.now = 4_000;
    expect(limiter.take('u1')).toBe(0);
    clock.now = 5_000;
    expect(limiter.take('u1')).toBe(5_000);
  });

  it('allows again once the oldest action leaves the window', () => {
    const { clock, limiter } = setup();
    limiter.take('u1');
    clock.now = 4_000;
    limiter.take('u1');
    clock.now = 9_999;
    expect(limiter.take('u1')).toBe(1);
    clock.now = 10_000;
    expect(limiter.take('u1')).toBe(0);
    expect(limiter.take('u1')).toBe(4_000);
  });

  it('does not extend the wait for refused attempts', () => {
    const { clock, limiter } = setup(1);
    limiter.take('u1');
    for (clock.now = 1_000; clock.now < 10_000; clock.now += 1_000) limiter.take('u1');
    expect(limiter.take('u1')).toBe(0);
  });

  it('counts each user separately', () => {
    const { limiter } = setup(1);
    expect(limiter.take('u1')).toBe(0);
    expect(limiter.take('u2')).toBe(0);
    expect(limiter.take('u1')).toBeGreaterThan(0);
  });

  it('never limits when the maximum is 0', () => {
    const { limiter } = setup(0);
    for (let i = 0; i < 100; i++) expect(limiter.take('u1')).toBe(0);
  });
});

describe('rateLimitMessage', () => {
  it('rounds the wait up to whole seconds', () => {
    expect(rateLimitMessage(1)).toBe("You're doing that too fast. Try again in 1 second.");
    expect(rateLimitMessage(1_001)).toBe("You're doing that too fast. Try again in 2 seconds.");
  });
});
