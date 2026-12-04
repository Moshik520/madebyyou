import { z } from 'zod';

export const payOrderSchema = z.object({
  cardToken: z.string().min(1).max(200),
});

export type PayOrderInput = z.infer<typeof payOrderSchema>;

/**
 * The Idempotency-Key header on checkout: optional, and when sent, a short
 * opaque string such as a UUID.
 */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/)
  .optional();
