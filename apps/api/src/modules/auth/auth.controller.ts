import type { Request, Response } from 'express';
import { adoptGuestSchema, guestSchema, loginSchema, registerSchema } from './auth.schema.js';
import { UnauthorizedError } from '../../platform/errors.js';        
import { adoptGuest, getUserById, loginUser, registerUser, startGuestSession } from './auth.service.js';

export async function register(req: Request, res: Response): Promise<void> {
  const input = registerSchema.parse(req.body);
  const user = await registerUser(input);

  res.status(201).json({ user });
}

export async function login(req: Request, res: Response): Promise<void> {
  const input = loginSchema.parse(req.body);
  const result = await loginUser(input);

  res.status(200).json(result);
}

export async function guest(req: Request, res: Response): Promise<void> {
  const input = guestSchema.parse(req.body ?? {});
  const result = await startGuestSession(input);

  res.status(201).json(result);
}

export async function adopt(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const input = adoptGuestSchema.parse(req.body);

  res.status(200).json(await adoptGuest(req.userId, input));
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const user = await getUserById(req.userId);

  res.status(200).json({ user });
}

