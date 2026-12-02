import { describe, expect, it } from 'vitest';
import { BadRequestError } from '../platform/errors.js';
import { assertUnderDailyLimit, dayAgo } from './access.js';

describe('assertUnderDailyLimit', () => {
  it('allows a call below the limit', () => {
    expect(() => assertUnderDailyLimit(39, 40, 'limit')).not.toThrow();
  });

  it('refuses the call that would go past the limit', () => {
    expect(() => assertUnderDailyLimit(40, 40, 'limit')).toThrow(BadRequestError);
  });
});

describe('dayAgo', () => {
  it('is exactly 24 hours before the given time', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    expect(dayAgo(now).toISOString()).toBe('2026-11-30T12:00:00.000Z');
  });
});
