import { BadRequestError } from '../platform/errors.js';

/**
 * A second line of defence behind approval: a stolen account or a runaway
 * client can only spend so much in a day.
 */
export function assertUnderDailyLimit(
  used: number,
  limit: number,
  message: string,
): void {
  if (used >= limit) {
    throw new BadRequestError(message);
  }
}

/** The start of the rolling window the daily limits count from. */
export function dayAgo(now: Date = new Date()): Date {
  return new Date(now.getTime() - 24 * 60 * 60 * 1000);
}
