import { Router } from 'express';
import { adopt, guest, login, me, register } from './auth.controller.js';
import { limitByIp } from '../../platform/rate-limit.js';
import { authLimits } from './auth.limits.js';
import { authenticate } from './auth.middleware.js';

export const authRouter = Router();

authRouter.post('/register', limitByIp(authLimits.registerPerIp), register);
authRouter.post('/login', limitByIp(authLimits.loginPerIp), login);
authRouter.post('/guest', limitByIp(authLimits.guestSessionsPerIp), guest);
authRouter.post('/adopt-guest', authenticate, adopt);
authRouter.get('/me', authenticate, me);
