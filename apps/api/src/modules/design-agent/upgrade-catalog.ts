import { isDarkColor, type ProductColor } from '../../platform/product-color.js';
import type { TextEffect, TextLayer } from '../../platform/compositor.js';
import type { FontId } from '../../platform/fonts.js';
import type { TextPlacement, UpgradeOption } from '../../providers/llm/types.js';

export type UpgradeStyle = {
  id: string;
  /** What the customer sees on the preview. */
  label: string;
  /** What the model reads when picking styles. */
  description: string;
  /** What the image model is asked to add. Never a change to the artwork itself. */
  addition: string;
  /** How the customer's text looks with this style, so it reads well on the picture. */
  font: FontId;
  textColor: string;
  textEffect: TextEffect;
  effectColor: string;
};

/**
 * The upgrades the agent can offer. The list is fixed in code: the model only
 * picks from it, so every offer is one we know how to make, and the wording
 * sent to the image model is ours, not the model's.
 *
 * An upgrade adds a frame and an effect around the design and restyles the
 * customer's text (font, colour and an outline, shadow or glow so it reads well
 * on the picture). It never redraws the picture.
 */
export const UPGRADE_STYLES: UpgradeStyle[] = [
  {
    id: 'gold-frame',
    label: 'מסגרת זהב חגיגית',
    description: 'thin ornamental gold frame with a soft warm glow; festive, elegant; text: warm gold text with a soft light glow',
    addition: 'a thin ornamental gold frame around the design and a soft warm golden glow behind it',
    font: 'frank',
    textColor: '#b8862b',
    textEffect: 'glow',
    effectColor: '#fff6d8',
  },
  {
    id: 'comic-bold',
    label: 'קומיקס נועז',
    description: 'thick black outline around the subject and a halftone comic burst behind it; bold, loud; text: yellow text with a thick black outline',
    addition: 'a thick black outline around the subject and a bold halftone comic-book burst shape behind it',
    font: 'secular',
    textColor: '#ffd400',
    textEffect: 'outline',
    effectColor: '#111111',
  },
  {
    id: 'sticker',
    label: 'מדבקה',
    description: 'white die-cut sticker border hugging the subject with a subtle drop shadow; playful; text: dark text with a white sticker outline',
    addition: 'a thick white die-cut sticker border that follows the outline of the subject, with a subtle drop shadow',
    font: 'rubik',
    textColor: '#1d1d1f',
    textEffect: 'outline',
    effectColor: '#ffffff',
  },
  {
    id: 'circle-badge',
    label: 'תג עגול',
    description: 'subject set inside a solid coloured circle like an emblem or badge; clean, iconic; text: navy text with a soft drop shadow',
    addition: 'a solid circular badge behind the subject, in a colour taken from the design, like an emblem',
    font: 'heebo',
    textColor: '#1a3a5c',
    textEffect: 'shadow',
    effectColor: '#000000',
  },
  {
    id: 'polaroid',
    label: 'פולארויד',
    description: 'white instant-photo frame with a thicker bottom edge; nostalgic, personal; text: handwritten dark text',
    addition: 'a white instant-photo frame around the design with a thicker bottom edge and a faint shadow',
    font: 'amatic',
    textColor: '#333333',
    textEffect: 'none',
    effectColor: '#ffffff',
  },
  {
    id: 'neon-glow',
    label: 'זוהר ניאון',
    description: 'bright neon outline glow around the subject; night, party, energetic; text: white text with a pink neon glow',
    addition: 'a bright neon glow outline tracing the subject, in a colour that suits the design',
    font: 'karantina',
    textColor: '#ffffff',
    textEffect: 'glow',
    effectColor: '#ff3fa4',
  },
  {
    id: 'minimal-line',
    label: 'קו דק ונקי',
    description: 'single thin line frame with generous spacing; minimal, calm, professional; text: clean dark text, no effect',
    addition: 'a single thin dark line frame around the design with generous empty space between them',
    font: 'assistant',
    textColor: '#222222',
    textEffect: 'none',
    effectColor: '#ffffff',
  },
  {
    id: 'vintage-stamp',
    label: 'חותמת וינטג׳',
    description: 'worn rectangular stamp border with a faded print texture on the border only; retro; text: rust text with a cream outline',
    addition: 'a worn rectangular vintage stamp border around the design, with faded print texture on the border only',
    font: 'suez',
    textColor: '#7a2e1f',
    textEffect: 'outline',
    effectColor: '#f3e6c8',
  },
];

const BY_ID = new Map(UPGRADE_STYLES.map((style) => [style.id, style]));

export function upgradeStyle(id: string): UpgradeStyle | undefined {
  return BY_ID.get(id);
}

/** The catalog as the model sees it when choosing. */
export const UPGRADE_OPTIONS: UpgradeOption[] = UPGRADE_STYLES.map((s) => ({
  id: s.id,
  label: s.label,
  description: s.description,
}));

/**
 * Keeps the model's picks honest: known ids only, no duplicates, exactly three.
 * Missing picks are filled from the top of the catalog.
 */
export function resolvePicks(picked: string[]): UpgradeStyle[] {
  const chosen: UpgradeStyle[] = [];

  for (const id of [...picked, ...UPGRADE_STYLES.map((s) => s.id)]) {
    const style = BY_ID.get(id);
    if (style && !chosen.includes(style)) chosen.push(style);
    if (chosen.length === 3) break;
  }

  return chosen;
}

/** The instruction for the image model. The first sentence is the rule. */
export function buildUpgradePrompt(style: UpgradeStyle, color: ProductColor | null = null): string {
  const lines = [
    'Keep the attached artwork exactly as it is: do not redraw, recolour, move or',
    'change any detail of it.',
    `Only add ${style.addition}.`,
    'Transparent background outside the added frame or effect. No text.',
  ];

  if (color) {
    const dark = isDarkColor(color.hex);
    lines.push(
      `It will be printed on a ${dark ? 'dark' : 'light'} product (${color.hex}),`,
      `so make the added frame or effect stand out clearly against ${dark ? 'a dark' : 'a light'} background.`,
    );
  }

  return lines.join(' ');
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(Number.isFinite(value) ? value : (min + max) / 2, min), max);

/**
 * Moves and resizes text boxes the way the agent suggested for one style. The
 * agent only proposes numbers: unknown boxes are ignored, and every value is
 * kept inside the print area and within a readable size, whatever it returned.
 * What the text says is never touched.
 */
export function applyTextLayout(layers: TextLayer[], layout: TextPlacement[]): TextLayer[] {
  return layers.map((layer) => {
    const placed = layout.find((p) => p.layerId === layer.id);
    if (!placed) return layer;

    return {
      ...layer,
      x: clamp(placed.x, 0.05, 0.95),
      y: clamp(placed.y, 0.05, 0.95),
      size: clamp(placed.size, 0.03, 0.4),
    };
  });
}

