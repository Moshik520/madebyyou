import type { FontId } from '../../platform/fonts.js';
import type { UpgradeOption } from '../../providers/llm/types.js';

export type UpgradeStyle = {
  id: string;
  /** What the customer sees on the preview. */
  label: string;
  /** What the model reads when picking styles. */
  description: string;
  /** What the image model is asked to add. Never a change to the artwork itself. */
  addition: string;
  /** The font and colour the customer's text switches to with this style. */
  font: FontId;
  textColor: string;
};

/**
 * The upgrades the agent can offer. The list is fixed in code: the model only
 * picks from it, so every offer is one we know how to make, and the wording
 * sent to the image model is ours, not the model's.
 *
 * An upgrade adds a frame and an effect around the design and restyles the
 * customer's text. It never redraws the picture.
 */
export const UPGRADE_STYLES: UpgradeStyle[] = [
  {
    id: 'gold-frame',
    label: 'מסגרת זהב חגיגית',
    description: 'thin ornamental gold frame with a soft warm glow; festive, elegant',
    addition: 'a thin ornamental gold frame around the design and a soft warm golden glow behind it',
    font: 'frank',
    textColor: '#b8862b',
  },
  {
    id: 'comic-bold',
    label: 'קומיקס נועז',
    description: 'thick black outline around the subject and a halftone comic burst behind it; bold, loud',
    addition: 'a thick black outline around the subject and a bold halftone comic-book burst shape behind it',
    font: 'secular',
    textColor: '#111111',
  },
  {
    id: 'sticker',
    label: 'מדבקה',
    description: 'white die-cut sticker border hugging the subject with a subtle drop shadow; playful',
    addition: 'a thick white die-cut sticker border that follows the outline of the subject, with a subtle drop shadow',
    font: 'rubik',
    textColor: '#1d1d1f',
  },
  {
    id: 'circle-badge',
    label: 'תג עגול',
    description: 'subject set inside a solid coloured circle like an emblem or badge; clean, iconic',
    addition: 'a solid circular badge behind the subject, in a colour taken from the design, like an emblem',
    font: 'heebo',
    textColor: '#1a3a5c',
  },
  {
    id: 'polaroid',
    label: 'פולארויד',
    description: 'white instant-photo frame with a thicker bottom edge; nostalgic, personal',
    addition: 'a white instant-photo frame around the design with a thicker bottom edge and a faint shadow',
    font: 'amatic',
    textColor: '#333333',
  },
  {
    id: 'neon-glow',
    label: 'זוהר ניאון',
    description: 'bright neon outline glow around the subject; night, party, energetic',
    addition: 'a bright neon glow outline tracing the subject, in a colour that suits the design',
    font: 'karantina',
    textColor: '#ff3fa4',
  },
  {
    id: 'minimal-line',
    label: 'קו דק ונקי',
    description: 'single thin line frame with generous spacing; minimal, calm, professional',
    addition: 'a single thin dark line frame around the design with generous empty space between them',
    font: 'assistant',
    textColor: '#222222',
  },
  {
    id: 'vintage-stamp',
    label: 'חותמת וינטג׳',
    description: 'worn rectangular stamp border with a faded print texture on the border only; retro',
    addition: 'a worn rectangular vintage stamp border around the design, with faded print texture on the border only',
    font: 'suez',
    textColor: '#7a2e1f',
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
export function buildUpgradePrompt(style: UpgradeStyle): string {
  return [
    'Keep the attached artwork exactly as it is: do not redraw, recolour, move or',
    'change any detail of it.',
    `Only add ${style.addition}.`,
    'Transparent background outside the added frame or effect. No text.',
  ].join(' ');
}
