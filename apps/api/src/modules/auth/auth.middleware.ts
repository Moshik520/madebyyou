import type { RequestHandler } from 'express';
import { UnauthorizedError } from '../../platform/errors.js';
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
