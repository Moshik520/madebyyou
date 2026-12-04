import { config } from '../platform/config.js';
import { AppError } from '../platform/errors.js';
import { logger } from '../platform/logger.js';
import { prisma } from '../platform/prisma.js';
import { currentContext } from '../platform/request-context.js';
import { dayAgo } from './access.js';
import { dollarsToMicros, wouldExceed } from './pricing.js';

/** Whether the current request comes from a demo guest. Looked up once per request. */
async function callerIsGuest(): Promise<boolean> {
  const context = currentContext();
  if (!context) return false;

  if (context.guest === undefined) {
    const user = await prisma.user.findUnique({
      where: { id: context.userId },
      select: { isGuest: true },
    });
    context.guest = user?.isGuest ?? false;
  }

  return context.guest;
}

/** What all guests together spent over the last 24 hours. */
export async function guestSpendToday(): Promise<number> {
  const result = await prisma.aiSpend.aggregate({
    where: { guest: true, createdAt: { gte: dayAgo() } },
    _sum: { costMicros: true },
  });

  return result._sum.costMicros ?? 0;
}

/**
 * Called before every paid model call. Guests share one daily budget, so a
 * call that might take their combined spend past it is refused. Approved
 * accounts are not affected.
 */
export async function assertGuestBudget(estimateMicros: number): Promise<void> {
  if (!(await callerIsGuest())) return;

  const spent = await guestSpendToday();

  if (wouldExceed(spent, estimateMicros, dollarsToMicros(config.GUEST_DAILY_BUDGET_USD))) {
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
        guest: await callerIsGuest(),
        label,
        costMicros,
      },
    });
  } catch (error) {
    logger.error({ err: error, label, costMicros }, 'could not record model spend');
  }
}
