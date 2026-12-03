/** The colour of the product a design is printed on. */
export type ProductColor = { name: string; hex: string };

/**
 * The colour a project is printed on: the one the customer picked, or the
 * product's first colour, which is the photo shown when none was picked.
 * Null for a product that comes in one unnamed colour.
 */
export function productColorOf(project: {
  color: ProductColor | null;
  product: { colors: ProductColor[] };
}): ProductColor | null {
  return project.color ?? project.product.colors[0] ?? null;
}

/** True for a dark product, where dark parts of a design would vanish. */
export function isDarkColor(hex: string): boolean {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  // Perceived brightness (ITU-R BT.601), 0 to 255.
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/**
 * The line that tells the image model what the print sits on. Asking for
 * "colours that stand out on dark" made it wash the whole drawing out: pale
 * colours and no dark line work. So the drawing is left alone, full colour
 * and normal outlines, and a thin contour of the opposite tone goes around the
 * outer silhouette only, the way die-cut stickers are made. A logo keeps its
 * brand colours either way.
 */
export function printedOnLine(color: ProductColor | null, keepColours = false): string | null {
  if (!color) return null;

  const dark = isDarkColor(color.hex);
  const tone = dark ? 'dark' : 'light';
  const contour = dark ? 'white' : 'dark grey';

  const on = `It will be printed on a ${tone} product (${color.hex}), which shows through wherever the image is transparent.`;
  const keep = keepColours
    ? 'Keep every colour of the logo exactly as it is.'
    : 'Keep the illustration exactly as the style asks: full, rich, saturated colours and its normal dark line work and shading. Do not lighten, wash out or pastel the colours because of the product.';

  return `${on} ${keep} To separate it from the product, add a thin clean ${contour} contour around the outer silhouette of the whole design only, like a die-cut sticker border.`;
}
