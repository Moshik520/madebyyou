import { randomUUID } from 'node:crypto';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { logger } from '../../platform/logger.js';
import { prisma } from '../../platform/prisma.js';

// Longer than the slowest request (an upgrade round making three images), so
// a lease never runs out while its request is still working.
const LEASE_MS = 4 * 60 * 1000;

/**
 * Runs `work` as the only model request on this design. A second request that
 * arrives meanwhile (a double click, another tab, a retry) is turned away with
 * a 409 instead of calling the model again and answering the same message
 * twice.
 *
 * The claim is a single conditional update, "mark it busy where it is free or
 * its lease has run out", which the database applies to the row one request at
 * a time. Unlike a database lock it holds no connection or transaction open
 * while the model works, so a slow image does not tie up the connection pool.
 * The lease expires on its own if the server dies mid-request.
 */
export async function withProjectLease<T>(
  userId: string,
  projectId: string,
  work: () => Promise<T>,
): Promise<T> {
  const token = randomUUID();
  const now = new Date();

  const { count } = await prisma.designProject.updateMany({
    where: {
      id: projectId,
      userId,
      OR: [{ busyUntil: null }, { busyUntil: { lt: now } }],
    },
    data: { busyUntil: new Date(now.getTime() + LEASE_MS), busyToken: token },
  });

  if (count === 0) {
    const exists = await prisma.designProject.findFirst({
      where: { id: projectId, userId },
      select: { id: true },
    });

    if (!exists) throw new NotFoundError('Design project not found');
    throw new AppError(409, 'PROJECT_BUSY', 'רגע, עוד עובד על הבקשה הקודמת');
  }

  try {
    return await work();
  } finally {
    // Only this request's lease: if it ran out and another request took over,
    // that one's lease stays.
    await prisma.designProject
      .updateMany({
        where: { id: projectId, busyToken: token },
        data: { busyUntil: null, busyToken: null },
      })
      .catch((error: unknown) => {
        logger.error({ err: error, projectId }, 'could not release design lease');
      });
  }
}
