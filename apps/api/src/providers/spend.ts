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

/**
 * Called before every paid model call. Everyone who is not approved shares one
 * daily budget, so a call that might take the combined spend past it is
 * refused before it runs. Approved accounts are not affected.
 */
export async function assertSharedBudget(estimateMicros: number): Promise<void> {
  if (!(await callerOnSharedBudget())) return;

  const spent = await sharedSpendToday();

  if (wouldExceed(spent, estimateMicros, dollarsToMicros(config.SHARED_DAILY_BUDGET_USD))) {
    throw new AppError(429, 'DEMO_BUDGET', 'הדמו מלא להיום. אפשר לנסות שוב מחר.');
  }
}

/** Records what a paid model call cost. Never fails the call it describes. */
export async function recordSpend(label: string, costMicros: number): Promise<void> {
  const context = currentContext();

  try {
    await prisma.aiSpend.create({
      data: {
        userId: context?.userId ?? null,
        sharedBudget: await callerOnSharedBudget(),
        label,
        costMicros,
      },
    });
  } catch (error) {
    logger.error({ err: error, label, costMicros }, 'could not record model spend');
  }
}
