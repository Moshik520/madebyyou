import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limit.js';

/** A limiter on a clock the test moves by hand. */
function limiterAt(start = 1_000_000) {
  let now = start;
  const limiter = new RateLimiter(3, 60_000, () => now);
  return { limiter, advance: (ms: number) => (now += ms) };
}

describe('RateLimiter', () => {
  it('allows attempts up to the limit, then asks to wait', () => {
    const { limiter } = limiterAt();

    for (let i = 0; i < 3; i++) {
      expect(limiter.retryAfter('ip')).toBe(0);
      limiter.record('ip');
    }

    expect(limiter.retryAfter('ip')).toBe(60);
  });

  it('counts each key on its own', () => {
    const { limiter } = limiterAt();
    for (let i = 0; i < 3; i++) limiter.record('busy');

    expect(limiter.retryAfter('busy')).toBeGreaterThan(0);
    expect(limiter.retryAfter('someone-else')).toBe(0);
  });

  it('lets old attempts fall out of the window one by one', () => {
    const { limiter, advance } = limiterAt();
    limiter.record('ip');
    advance(20_000);
    limiter.record('ip');
    limiter.record('ip');

    // The first attempt leaves the window after 60s; 20s have passed.
    expect(limiter.retryAfter('ip')).toBe(40);

    advance(40_001);
    expect(limiter.retryAfter('ip')).toBe(0);
  });

  it('starts over after a reset', () => {
    const { limiter } = limiterAt();
    for (let i = 0; i < 3; i++) limiter.record('email');

    limiter.reset('email');

    expect(limiter.retryAfter('email')).toBe(0);
  });
});
