import type { RequestHandler } from 'express';
import { AppError } from './errors.js';

/**
 * Counts attempts per key (an IP address, an email) over a sliding window.
 *
 * Kept in this process's memory: enough for the single API server this site
 * runs on, and it costs no database round trip on every login. Counts reset
 * when the server restarts. With more than one API process the counts would
 * have to move to shared storage (Postgres or Redis), or each process would
 * allow the full limit on its own.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Seconds until `key` may try again, or 0 if it is under the limit. */
  retryAfter(key: string): number {
    const recent = this.recent(key);
    if (recent.length < this.max) return 0;
    return Math.ceil((recent[0] + this.windowMs - this.now()) / 1000);
  }

  /** Counts one attempt by `key`. */
  record(key: string): void {
    const recent = this.recent(key);
    recent.push(this.now());
    this.hits.set(key, recent);
  }

  /** Forgets `key`, e.g. after a successful login. */
  reset(key: string): void {
    this.hits.delete(key);
  }

  private recent(key: string): number[] {
    const since = this.now() - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((at) => at > since);

    // Drop keys that have gone quiet, so the map does not grow without end.
    if (recent.length === 0) this.hits.delete(key);
    else this.hits.set(key, recent);

    return recent;
  }
}

export function tooManyAttempts(retryAfterSeconds: number): AppError {
  return new AppError(429, 'RATE_LIMITED', 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.', {
    retryAfterSeconds,
  });
}

/**
 * Turns away a client IP that has gone over `limiter`'s limit, with 429 and a
 * Retry-After header (set by the error handler). Every request counts,
 * successful or not.
 *
 * req.ip is the real client only because the app trusts the one proxy in front
 * of it (nginx, or Vite in development). Without that every request would seem
 * to come from the proxy, and one busy client would lock everyone out.
 */
export function limitByIp(limiter: RateLimiter): RequestHandler {
  return (req, _res, next) => {
    const key = req.ip ?? 'unknown';
    const wait = limiter.retryAfter(key);

    if (wait > 0) {
      next(tooManyAttempts(wait));
      return;
    }

    limiter.record(key);
    next();
  };
}
