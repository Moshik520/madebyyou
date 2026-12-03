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
  /** Makes the text stand out from the picture behind it. */
  effect: z.enum(['none', 'outline', 'shadow', 'glow']).default('none'),
  effectColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#ffffff'),
});

export type TextEffect = TextLayer['effect'];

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

  const text = await sharp({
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

  return layer.effect === 'none' ? text : withEffect(text, layer, fontPx);
}

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/**
 * Draws an outline, a shadow or a glow behind the text. The effect is built
 * from the text's own shape (its alpha channel), grown or blurred and filled
 * with the effect colour, so it hugs every letter in any font.
 */
async function withEffect(text: Buffer, layer: TextLayer, fontPx: number): Promise<Buffer> {
  // Room around the letters for the effect to spread into. Equal on all sides,
  // so the text's centre does not move.
  const pad = Math.ceil(fontPx * 0.25);
  const padded = await sharp(text)
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: TRANSPARENT })
    .png()
    .toBuffer();

  const { data: mask, info } = await sharp(padded)
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;

  /** The letters' shape filled with the effect colour, at a given strength. */
  const fill = (opacity: number) => {
    const alpha = opacity === 1 ? mask : Buffer.from(mask.map((v) => Math.round(v * opacity)));

    return sharp({ create: { width, height, channels: 3, background: layer.effectColor } })
      .joinChannel(alpha, { raw: { width, height, channels: 1 } })
      .png()
      .toBuffer();
  };

  /**
   * The letters grown by `radius`: copies of their shape laid around a circle.
   * This hugs every letter in any font, where sharp's morphology operators
   * treat a light shape on a dark background the wrong way round.
   */
  const grown = async (radius: number) => {
    const shape = await fill(1);
    const steps = 16;
    const copies = Array.from({ length: steps }, (_, i) => {
      const angle = (i / steps) * Math.PI * 2;
      return {
        input: shape,
        left: Math.round(Math.cos(angle) * radius),
        top: Math.round(Math.sin(angle) * radius),
      };
    });

    return sharp({ create: { width, height, channels: 4, background: TRANSPARENT } })
      .composite([...copies, { input: shape, left: 0, top: 0 }])
      .png()
      .toBuffer();
  };

  let effect: Buffer;
  let offset = { left: 0, top: 0 };

  switch (layer.effect) {
    case 'outline':
      effect = await grown(Math.max(1, Math.round(fontPx * 0.06)));
      break;
    case 'glow':
      effect = await sharp(await grown(Math.max(1, Math.round(fontPx * 0.05))))
        .blur(Math.max(0.5, fontPx * 0.09))
        .png()
        .toBuffer();
      break;
    default:
      effect = await sharp(await fill(0.55))
        .blur(Math.max(0.5, fontPx * 0.04))
        .png()
        .toBuffer();
      offset = { left: Math.round(fontPx * 0.05), top: Math.round(fontPx * 0.06) };
  }

  return sharp({ create: { width, height, channels: 4, background: TRANSPARENT } })
    .composite([
      { input: effect, left: offset.left, top: offset.top },
      { input: padded, left: 0, top: 0 },
    ])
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
    // Fitted 'inside' rather than padded to the box, so the edges that are kept
    // inside the print area are the picture's own: a tall picture in a wide
    // area can still slide sideways at full size.
    const fitted = await sharp(input.artwork)
      .resize(box.width, box.height, { fit: 'inside' })
      .png()
      .toBuffer();
    const fittedMeta = await sharp(fitted).metadata();

    layers.push({
      input: fitted,
      ...centredWithin(canvas, { width: fittedMeta.width ?? 0, height: fittedMeta.height ?? 0 }, {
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
