import { z } from 'zod';
import { textLayersSchema } from '../../platform/compositor.js';

export const chooseColorSchema = z.object({
  colorId: z.string().min(1),
});

export const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(1000),
});

export const chooseModeSchema = z.object({
  mode: z.enum(['GENERATE', 'UPLOAD', 'TEXT']),
});

export const attachSourceSchema = z.object({
  assetId: z.string().min(1),
});

export const sourceActionSchema = z.object({
  action: z.enum(['TRANSFORM', 'TEXT', 'AS_IS']),
});

/** One save from the editor: where the picture sits and the text on it. */
export const designEditSchema = z.object({
  placement: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    scale: z.number().min(0.1).max(1),
  }),
  layers: textLayersSchema,
});
