import sharp, { type OverlayOptions } from 'sharp';
import { z } from 'zod';
import { FONT_IDS, FONTS, fontFile } from './fonts.js';

/**
 * Where artwork may be placed on a product image. Stored per product as Json,
 * so it is validated here rather than by the database.
 */
export const printAreaSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  shape: z.string().optional(),
});

export type PrintArea = z.infer<typeof printAreaSchema>;

export function parsePrintArea(value: unknown): PrintArea {
  const result = printAreaSchema.safeParse(value);

  if (!result.success) {
    throw new Error('Product has an invalid printArea');
  }

  return result.data;
}

export type Placement = { x: number; y: number; scale: number };

export const defaultPlacement: Placement = { x: 0.5, y: 0.5, scale: 1 };

/**
 * A line of text the customer placed on the design. Positions are fractions of
 * the print area, like the artwork's placement, so the same layer lands in the
 * same spot on the preview, the mockup and the print file.
 */
export const textLayerSchema = z.object({
  id: z.string().min(1).max(64),
  content: z.string().trim().min(1).max(80),
  font: z.enum(FONT_IDS),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /** Centre of the text, as fractions of the print area. */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  /** Font size as a fraction of the print area's height. */
  size: z.number().min(0.03).max(0.5),
});

export type TextLayer = z.infer<typeof textLayerSchema>;

export const textLayersSchema = z.array(textLayerSchema).max(10);

/** Whatever is stored in the Json column, coerced back into valid layers. */
export function parseTextLayers(value: unknown): TextLayer[] {
  const result = textLayersSchema.safeParse(value);
  return result.success ? result.data : [];
}

/** The longer side of the print file, in pixels. Enough for crisp text. */
const PRINT_LONG_SIDE = 2400;

/** Comfortably under libvips' limit for a rendered text image. */
const MAX_TEXT_WIDTH = 12000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function escapeMarkup(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** The print file's pixel size: the print area's shape, at print resolution. */
export function printCanvasSize(printArea: PrintArea): { width: number; height: number } {
  const ratio = printArea.width / printArea.height;

  return ratio >= 1
    ? { width: PRINT_LONG_SIDE, height: Math.round(PRINT_LONG_SIDE / ratio) }
    : { width: Math.round(PRINT_LONG_SIDE * ratio), height: PRINT_LONG_SIDE };
}

/**
 * Renders one text layer with its own font file. Pango does the shaping and
 * the right-to-left ordering, so Hebrew mixed with digits or English comes out
 * in the right order.
 */
async function renderText(layer: TextLayer, canvasHeight: number): Promise<Buffer> {
  // libvips refuses a text image wider than it can hold. A line that long ends
  // up shrunk to the print area's width anyway, so it is drawn smaller first.
  const fitsWidth = Math.floor(MAX_TEXT_WIDTH / (layer.content.length * 0.8));
  const fontPx = Math.max(8, Math.min(Math.round(layer.size * canvasHeight), fitsWidth));

  return sharp({
    text: {
      text: `<span foreground="${layer.color}">${escapeMarkup(layer.content)}</span>`,
      font: `${FONTS[layer.font].family} ${fontPx}px`,
      fontfile: fontFile(layer.font),
      rgba: true,
      dpi: 72,
    },
  })
    .png()
    .toBuffer();
}

/** Places an image centred on a point, kept inside the canvas. */
function centredWithin(
  canvas: { width: number; height: number },
  box: { width: number; height: number },
  centre: { x: number; y: number },
) {
  return {
    left: Math.round(clamp(centre.x - box.width / 2, 0, Math.max(0, canvas.width - box.width))),
    top: Math.round(clamp(centre.y - box.height / 2, 0, Math.max(0, canvas.height - box.height))),
  };
}

/**
 * The print file: a transparent canvas the shape of the print area, with the
 * artwork where the customer put it and the text on top. This is what the
 * printer receives, and the mockup is built from it, so the two always match.
 *
 * `artwork` is null for a text-only design.
 */
export async function renderPrint(input: {
  artwork: Buffer | null;
  placement?: Placement;
  textLayers?: TextLayer[];
  printArea: PrintArea;
}): Promise<Buffer> {
  const canvas = printCanvasSize(input.printArea);
  const placement = input.placement ?? defaultPlacement;
  const layers: OverlayOptions[] = [];

  if (input.artwork) {
    const box = {
      width: Math.max(1, Math.round(canvas.width * placement.scale)),
      height: Math.max(1, Math.round(canvas.height * placement.scale)),
    };

    // Fit, never crop: a logo with its edges cut off is worse than a small one.
    const fitted = await sharp(input.artwork)
      .resize(box.width, box.height, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();

    layers.push({
      input: fitted,
      ...centredWithin(canvas, box, {
        x: placement.x * canvas.width,
        y: placement.y * canvas.height,
      }),
    });
  }

  for (const layer of input.textLayers ?? []) {
    let text = await renderText(layer, canvas.height);
    let meta = await sharp(text).metadata();

    // A line longer than the print area is shrunk to fit rather than cut off.
    if ((meta.width ?? 0) > canvas.width) {
      text = await sharp(text).resize({ width: canvas.width }).png().toBuffer();
      meta = await sharp(text).metadata();
    }

    const box = { width: meta.width ?? 0, height: meta.height ?? 0 };

    layers.push({
      input: text,
      ...centredWithin(canvas, box, {
        x: layer.x * canvas.width,
        y: layer.y * canvas.height,
      }),
    });
  }

  return sharp({
    create: {
      width: canvas.width,
      height: canvas.height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(layers)
    .png()
    .toBuffer();
}

/** The print file laid onto the product photo, inside its print area. */
export async function renderMockup(input: {
  productImage: Buffer;
  print: Buffer;
  printArea: PrintArea;
}): Promise<Buffer> {
  const { productImage, print, printArea } = input;

  const fitted = await sharp(print)
    .resize(printArea.width, printArea.height, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  return sharp(productImage)
    .composite([{ input: fitted, left: printArea.x, top: printArea.y }])
    .png()
    .toBuffer();
}
