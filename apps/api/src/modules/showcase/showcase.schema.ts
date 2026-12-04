import { z } from 'zod';

/** The few words a customer writes about their design. */
export const SHOWCASE_TEXT_MAX = 280;

export const SHOWCASE_NAME_MAX = 30;

export const sharePostSchema = z.object({
  text: z.string().trim().min(2, 'כתבו כמה מילים על העיצוב').max(SHOWCASE_TEXT_MAX),
  // Only a visitor without an account signs with a name of their choice.
  name: z.string().trim().max(SHOWCASE_NAME_MAX).optional(),
});

export type SharePostInput = z.infer<typeof sharePostSchema>;
