import { Router } from 'express';
import { guest, login, me, register } from './auth.controller.js';
import { authenticate } from './auth.middleware.js';

export const authRouter = Router();

authRouter.post('/register', register);
authRouter.post('/login', login);
authRouter.post('/guest', guest);
authRouter.get('/me', authenticate, me);
