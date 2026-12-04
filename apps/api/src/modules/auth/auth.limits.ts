import { config } from '../../platform/config.js';
import { RateLimiter } from '../../platform/rate-limit.js';

const MINUTE = 60 * 1000;

// Test runs that are not about rate limits raise every limit at once.
const m = config.RATE_LIMIT_MULTIPLIER;

/**
 * Limits on the endpoints anyone can call without an account.
 *
 * Per IP they stop one client hammering the server: every login runs Argon2,
 * which is slow on purpose and would tie up the small server. Per email they
 * stop password guessing against one account even when the attacker spreads
 * the attempts over many addresses.
 */
export const authLimits = {
  loginPerIp: new RateLimiter(10 * m, MINUTE),
  failedLoginsPerEmail: new RateLimiter(5 * m, 15 * MINUTE),
  registerPerIp: new RateLimiter(10 * m, 60 * MINUTE),
  guestSessionsPerIp: new RateLimiter(10 * m, 60 * MINUTE),
};
