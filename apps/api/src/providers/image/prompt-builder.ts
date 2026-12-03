import { printedOnLine, type ProductColor } from '../../platform/product-color.js';
import type { DesignBrief, ImageKind } from '../llm/types.js';

/**
 * Brief -> prompt. Deterministic: the same brief always produces the same
 * string, so two versions can be compared and a result can be reproduced.
 */
export function buildImagePrompt(brief: DesignBrief, color: ProductColor | null = null): string {
  const parts: string[] = [];

  if (brief.subject) parts.push(brief.subject);
  if (brief.style) parts.push(brief.style);
  if (brief.colorPalette.length > 0) {
    parts.push(`${brief.colorPalette.join(' and ')} color palette`);
  }
  if (brief.mood) parts.push(`${brief.mood} mood`);

  parts.push('centered composition');
  parts.push('transparent background');
  parts.push('no text');

  let prompt = parts.join(', ');

  if (brief.negative) prompt += `. Avoid: ${brief.negative}`;

  const on = printedOnLine(color);
  return on ? `${prompt}. ${on}` : prompt;
}

/**
 * Opening lines for the image-to-image path, per kind of picture.
 *
 * Editing models default to the safest reading of an instruction, which for
 * "a wolf with this person's face" is pasting the photo onto an animal. Getting
 * a single blended result takes explicit instructions to reinterpret rather
 * than composite, and what has to be preserved depends on what the picture is.
 */
function editOpening(kind: ImageKind, subject: string): string[] {
  switch (kind) {
    case 'PERSON':
      return [
        `Reimagine the person in the attached photograph as ${subject}.`,
        'This is a single, unified character — not a collage.',
        "Keep the person's recognisable likeness: face shape, features, expression" +
          ' and hair, reinterpreted in the new form.',
        'Blend skin, fur and anatomy seamlessly, with consistent lighting and one' +
          ' coherent art style across the whole image.',
      ];
    case 'ANIMAL':
      return [
        `Reimagine the animal in the attached photograph as ${subject}.`,
        'It must stay recognisably the same animal: keep its breed, coat colours,' +
          ' markings, eye colour and the shape of its face and ears.',
        'Render it as one coherent illustration, not a photo pasted into a drawing.',
      ];
    case 'LOGO':
      return [
        `Restyle the attached logo as ${subject}.`,
        'Keep every letter, symbol, shape and proportion of the logo exactly as it' +
          ' is, and keep its brand colours unless asked otherwise.',
        'Change only the rendering style. Do not add, remove or rewrite any text.',
      ];
    case 'OTHER':
      return [
        `Reimagine the attached picture as ${subject}.`,
        'Keep its main subject and composition recognisable, rendered as one' +
          ' coherent illustration.',
      ];
  }
}

/** Prompt for the image-to-image path. */
export function buildEditPrompt(
  brief: DesignBrief,
  kind: ImageKind = 'OTHER',
  color: ProductColor | null = null,
): string {
  const parts = editOpening(kind, brief.subject ?? 'an illustration');

  if (brief.style) parts.push(`Art style: ${brief.style}.`);

  if (brief.colorPalette.length > 0) {
    parts.push(`Colour palette: ${brief.colorPalette.join(' and ')}.`);
  }

  if (brief.mood) parts.push(`Mood: ${brief.mood}.`);

  parts.push('Centered composition, transparent background, no text.');

  parts.push(
    'Avoid: a photo pasted onto a body, visible seams or cut-out edges,' +
      ' mismatched lighting, two separate subjects.',
  );

  if (brief.negative) parts.push(`Also avoid: ${brief.negative}.`);

  const on = printedOnLine(color, kind === 'LOGO');
  if (on) parts.push(on);

  return parts.join(' ');
}
