import { z } from 'zod';

/** The few words a customer writes about their design. */
export const SHOWCASE_TEXT_MAX = 280;

export const sharePostSchema = z.object({
  text: z.string().trim().min(2, 'כתבו כמה מילים על העיצוב').max(SHOWCASE_TEXT_MAX),
});

export type SharePostInput = z.infer<typeof sharePostSchema>;
