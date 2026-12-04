import { randomUUID } from 'node:crypto';
import { prisma } from '../../platform/prisma.js';
import { config } from '../../platform/config.js';
import { AppError, ConflictError, UnauthorizedError } from '../../platform/errors.js';
import { hashPassword, verifyPassword } from './password.js';
import { tooManyAttempts } from '../../platform/rate-limit.js';
import { authLimits } from './auth.limits.js';
import { signAccessToken, verifyAccessToken } from './token.js';
import type { AdoptGuestInput, GuestInput, LoginInput, RegisterInput } from './auth.schema.js';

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
 * Opens an anonymous chat session for a visitor who is not signed in. It owns
 * their designs and nothing else; its model calls come out of the shared daily
 * budget, checked before every call.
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
      name: null,
      isGuest: true,
      signupRef: input.ref?.toLowerCase() ?? null,
    },
    select: { id: true, email: true, name: true, aiAccess: true, isGuest: true },
  });

  return { token: await signAccessToken(user.id), user };
}

/**
 * Someone who designed without an account and then signs in keeps their work:
 * the anonymous session's designs and shared posts move to the account (a post
 * keeps the name it was signed with) and the session is
 * closed. Its spend rows stay as they are, so the shared budget still counts them.
 */
export async function adoptGuest(userId: string, input: AdoptGuestInput): Promise<{ moved: number }> {
  let guestId: string;

  try {
    guestId = await verifyAccessToken(input.guestToken);
  } catch {
    // An expired anonymous session simply has nothing to hand over.
    return { moved: 0 };
  }

  if (guestId === userId) return { moved: 0 };

  const [guest, member] = await Promise.all([
    prisma.user.findUnique({ where: { id: guestId }, select: { isGuest: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { isGuest: true } }),
  ]);

  // Only an anonymous session hands over, and only to a real account.
  if (!guest?.isGuest || !member || member.isGuest) return { moved: 0 };

  const [projects] = await prisma.$transaction([
    prisma.designProject.updateMany({ where: { userId: guestId }, data: { userId } }),
    prisma.asset.updateMany({ where: { userId: guestId }, data: { userId } }),
    prisma.showcasePost.updateMany({ where: { userId: guestId }, data: { userId } }),
    prisma.user.delete({ where: { id: guestId } }),
  ]);

  return { moved: projects.count };
}

export async function loginUser(input: LoginInput) {
  // Too many wrong passwords for this email lately: refuse before checking,
  // so even the right password does not help a guesser. Unknown emails are
  // counted the same way, or the lock-out would reveal which ones exist.
  const failures = authLimits.failedLoginsPerEmail;
  const wait = failures.retryAfter(input.email);
  if (wait > 0) throw tooManyAttempts(wait);

  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user) {
    await verifyPassword(await dummyHash, input.password);
    failures.record(input.email);
    throw new UnauthorizedError('Invalid email or password');
  }

  const passwordMatches = await verifyPassword(user.passwordHash, input.password);

  if (!passwordMatches) {
    failures.record(input.email);
    throw new UnauthorizedError('Invalid email or password');
  }

  failures.reset(input.email);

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

