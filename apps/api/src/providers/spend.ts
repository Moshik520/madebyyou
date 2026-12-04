import { config } from '../platform/config.js';
import { AppError } from '../platform/errors.js';
import { logger } from '../platform/logger.js';
import { prisma } from '../platform/prisma.js';
import { currentContext } from '../platform/request-context.js';
import { dayAgo } from './access.js';
import { dollarsToMicros, wouldExceed } from './pricing.js';

/**
 * Whether the current request is paid from the shared budget: anyone the admin
 * has not approved, signed in or anonymous. Looked up once per request. Calls
 * outside a request (local scripts) are not limited.
 */
async function callerOnSharedBudget(): Promise<boolean> {
  const context = currentContext();
  if (!context) return false;

  if (context.sharedBudget === undefined) {
    const user = await prisma.user.findUnique({
      where: { id: context.userId },
      select: { aiAccess: true },
    });
    context.sharedBudget = !user?.aiAccess;
  }

  return context.sharedBudget;
}

/** What everyone on the shared budget spent together over the last 24 hours. */
export async function sharedSpendToday(): Promise<number> {
  const result = await prisma.aiSpend.aggregate({
    where: { sharedBudget: true, createdAt: { gte: dayAgo() } },
    _sum: { costMicros: true },
  });

  return result._sum.costMicros ?? 0;
}

// Any fixed number: it names the one lock that guards the shared budget.
const SHARED_BUDGET_LOCK = 7_202_612;

function demoFull(): AppError {
  return new AppError(429, 'DEMO_BUDGET', 'הדמו מלא להיום. אפשר לנסות שוב מחר.');
}

/**
 * Called before every paid model call. Writes the call down at its estimated
 * cost straight away, so a request that arrives a moment later already sees
 * it, and returns the row to settle once the real cost is known.
 *
 * Checking the budget and writing the row must happen as one step: otherwise
 * many requests arriving together would all read the same total, all pass, and
 * only be written down after their model calls finished, seconds later. A
 * Postgres advisory lock makes that step one-at-a-time. It is held only for the
 * read and the insert, a few milliseconds, never during the model call, and it
 * works across any number of API processes.
 *
 * Approved accounts are outside the budget and are only written down. Returns
 * null if that write failed, which never stops their call.
 */
export async function reserveSpend(label: string, estimateMicros: number): Promise<string | null> {
  const userId = currentContext()?.userId ?? null;

  if (!(await callerOnSharedBudget())) {
    try {
      const row = await prisma.aiSpend.create({
        data: { userId, sharedBudget: false, label, costMicros: estimateMicros },
        select: { id: true },
      });
      return row.id;
    } catch (error) {
      logger.error({ err: error, label }, 'could not record model spend');
      return null;
    }
  }

  // On the shared budget a failure here refuses the call: if the budget cannot
  // be checked, it is safer not to spend.
  const cap = dollarsToMicros(config.SHARED_DAILY_BUDGET_USD);

  return prisma.$transaction(async (tx) => {
    // Released automatically when the transaction ends.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SHARED_BUDGET_LOCK})`;

    const { _sum } = await tx.aiSpend.aggregate({
      where: { sharedBudget: true, createdAt: { gte: dayAgo() } },
      _sum: { costMicros: true },
    });

    if (wouldExceed(_sum.costMicros ?? 0, estimateMicros, cap)) {
      throw demoFull();
    }

    const row = await tx.aiSpend.create({
      data: { userId, sharedBudget: true, label, costMicros: estimateMicros },
      select: { id: true },
    });

    return row.id;
  });
}

/**
 * Replaces the estimate with what the call really cost. If this write fails the
 * estimate stays, which errs towards stopping early rather than overspending.
 */
export async function settleSpend(id: string | null, costMicros: number): Promise<void> {
  if (!id) return;

  try {
    await prisma.aiSpend.update({ where: { id }, data: { costMicros } });
  } catch (error) {
    logger.error({ err: error, id, costMicros }, 'could not settle model spend');
  }
}

/** Gives the place back when the call failed and the provider charged nothing. */
export async function releaseSpend(id: string | null): Promise<void> {
  if (!id) return;

  try {
    await prisma.aiSpend.delete({ where: { id } });
  } catch (error) {
    logger.error({ err: error, id }, 'could not release model spend');
  }
}

/**
 * Runs one paid model call inside a reservation: reserve at the estimate, make
 * the call, then settle at the real cost, or give the place back if the call
 * threw. A budget refusal throws before the call is made.
 */
export async function withSpend<T>(
  label: string,
  estimateMicros: number,
  call: () => Promise<T>,
  costOf: (result: T) => number,
): Promise<T> {
  const id = await reserveSpend(label, estimateMicros);

  let result: T;

  try {
    result = await call();
  } catch (error) {
    await releaseSpend(id);
    throw error;
  }

  await settleSpend(id, costOf(result));
  return result;
}
