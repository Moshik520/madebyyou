import { Router } from 'express';
import { authenticate } from '../auth/auth.middleware.js';
import { list, mine, remove, share } from './showcase.controller.js';

export const showcaseRouter = Router();

// The page itself is public.
showcaseRouter.get('/', list);

showcaseRouter.get('/mine', authenticate, mine);
showcaseRouter.put('/versions/:versionId', authenticate, share);
showcaseRouter.delete('/:postId', authenticate, remove);
