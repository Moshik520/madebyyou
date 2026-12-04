import { randomUUID } from 'node:crypto';
import { prisma } from '../../platform/prisma.js';
import { config } from '../../platform/config.js';
import { AppError, ConflictError, UnauthorizedError } from '../../platform/errors.js';
import { hashPassword, verifyPassword } from './password.js';
import { signAccessToken } from './token.js';
import type { GuestInput, LoginInput, RegisterInput } from './auth.schema.js';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

export async function registerUser(input: RegisterInput) {
  const passwordHash = await hashPassword(input.password);

  try {
    return await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        name: input.name ?? null,
        signupRef: input.ref?.toLowerCase() ?? null,
      },
      select: {
        id: true,
        email: true,
        name: true,
        aiAccess: true,
        isGuest: true,
        createdAt: true,
      },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new ConflictError('Email is already registered');
    }
    throw error;
  }
}

const dummyHash = hashPassword(randomUUID());

/**
 * Opens a demo account in one click, for someone who wants to try the chat
 * without registering. It can use the real models at once; what keeps that
 * safe is the budget all guests share, checked before every model call.
 */
export async function startGuestSession(input: GuestInput) {
  const openedLastHour = await prisma.user.count({
    where: { isGuest: true, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  });

  if (openedLastHour >= config.GUESTS_PER_HOUR) {
    throw new AppError(429, 'TOO_MANY_GUESTS', 'הדמו עמוס כרגע. נסו שוב בעוד כמה דקות.');
  }

  const user = await prisma.user.create({
    data: {
      email: `guest-${randomUUID()}@guest.madebyyou`,
      // Nobody signs in to a guest account with a password; it lives on its token.
      passwordHash: await hashPassword(randomUUID()),
      name: 'אורח',
      aiAccess: true,
      isGuest: true,
      signupRef: input.ref?.toLowerCase() ?? null,
    },
    select: { id: true, email: true, name: true, aiAccess: true, isGuest: true },
  });

  return { token: await signAccessToken(user.id), user };
}

export async function loginUser(input: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user) {
    await verifyPassword(await dummyHash, input.password);
    throw new UnauthorizedError('Invalid email or password');
  }

  const passwordMatches = await verifyPassword(user.passwordHash, input.password);

  if (!passwordMatches) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const token = await signAccessToken(user.id);

  return {
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      aiAccess: user.aiAccess,
      isGuest: user.isGuest,
    },
  };
}

export async function getUserById(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, aiAccess: true, isGuest: true, createdAt: true },
  });

  if (!user) {
    throw new UnauthorizedError('User no longer exists');
  }

  return user;
}

