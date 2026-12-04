import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../platform/prisma.js';
import { runWithContext } from '../platform/request-context.js';
import { releaseSpend, reserveSpend, sharedSpendToday } from './spend.js';

/**
 * The shared budget under concurrent load, against a real Postgres.
 * vitest.db.config.ts sets the cap to $0.50, which is 500,000 micro-dollars.
 */

const ESTIMATE = 80_000; // $0.08 per call, so 6 calls fit under the cap and the 7th does not.

let userId: string;

/** Runs `fn` as if it were part of a request by the test user. */
function asTestUser<T>(fn: () => Promise<T>): Promise<T> {
  return runWithContext({ userId }, fn);
}

beforeAll(async () => {
  // Not approved, so every call comes out of the shared budget.
  const user = await prisma.user.create({
    data: {
      email: `budget-test-${Date.now()}@example.com`,
      passwordHash: 'not-used',
      aiAccess: false,
    },
  });
  userId = user.id;
});

beforeEach(async () => {
  // Each test starts from an empty shared budget.
  await prisma.aiSpend.deleteMany({ where: { sharedBudget: true } });
});

afterAll(async () => {
  await prisma.aiSpend.deleteMany({ where: { sharedBudget: true } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

describe('shared budget under concurrent requests', () => {
  it('lets exactly as many calls through as fit under the cap', async () => {
    // All 50 start before any of them is awaited, so they really race. A loop
    // with await inside would run them one by one and prove nothing.
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => asTestUser(() => reserveSpend('test', ESTIMATE))),
    );

    const passed = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r) => r.status === 'rejected');

    expect(passed).toHaveLength(6);
    expect(refused).toHaveLength(44);
    for (const r of refused) {
      expect(r.reason).toMatchObject({ code: 'DEMO_BUDGET' });
    }
    expect(await sharedSpendToday()).toBeLessThanOrEqual(500_000);
  });

  it('gives the place back when a call is released', async () => {
    const ids: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      ids.push(await asTestUser(() => reserveSpend('test', ESTIMATE)));
    }

    await expect(asTestUser(() => reserveSpend('test', ESTIMATE))).rejects.toMatchObject({
      code: 'DEMO_BUDGET',
    });

    await releaseSpend(ids[0]);

    await expect(asTestUser(() => reserveSpend('test', ESTIMATE))).resolves.toEqual(
      expect.any(String),
    );
  });
});
