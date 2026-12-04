import { z } from 'zod';

/** Where a visitor came from, e.g. "cv". Anything odd is dropped, not refused. */
export const signupRefSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9_-]{1,32}$/i)
  .optional()
  .catch(undefined);

export const registerSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().trim().min(2).max(80).optional(),
  ref: signupRefSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const guestSchema = z.object({ ref: signupRefSchema }).default({ ref: undefined });

export type GuestInput = z.infer<typeof guestSchema>;

export const adoptGuestSchema = z.object({ guestToken: z.string().min(1) });

export type AdoptGuestInput = z.infer<typeof adoptGuestSchema>;
