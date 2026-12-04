import type { RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '../../platform/errors.js';
import { prisma } from '../../platform/prisma.js';
import { runWithContext } from '../../platform/request-context.js';
import { verifyAccessToken } from './token.js';

export const authenticate: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.headers.authorization;

    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or malformed Authorization header');
    }

    const token = header.slice('Bearer '.length).trim();

    req.userId = await verifyAccessToken(token);
  } catch (error) {
    next(error);
    return;
  }

  // Everything after this point, model calls included, knows whose request it is.
  runWithContext({ userId: req.userId }, () => next());
};

/**
 * Real model calls cost money, so the design chat is open only to accounts an
 * admin approved. Read from the database on every request rather than carried
 * in the JWT, so revoking access takes effect on the next request.
 */
export const requireAiAccess: RequestHandler = async (req, _res, next) => {
  try {
    const user = req.userId
      ? await prisma.user.findUnique({
          where: { id: req.userId },
          select: { aiAccess: true },
        })
      : null;

    if (!user?.aiAccess) {
      throw new ForbiddenError("הצ'אט פתוח כרגע לחשבונות מאושרים בלבד");
    }

    next();
  } catch (error) {
    next(error);
  }
};
