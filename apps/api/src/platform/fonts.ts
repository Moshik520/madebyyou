import { resolve } from 'node:path';
import { ASSETS_ROOT } from './assets.js';

export type PurposeCategory = 'GIFT' | 'EVENT' | 'PERSONAL' | 'BUSINESS';

export type FontId =
  | 'amatic'
  | 'suez'
  | 'rubik'
  | 'frank'
  | 'secular'
  | 'karantina'
  | 'heebo'
  | 'assistant';

type FontEntry = {
  /** The family name inside the TTF, which Pango matches on. */
  family: string;
  file: string;
};

/**
 * Every font ships with the app instead of being installed on the server, so
 * the printed text looks the same on a laptop and in the container. All of them
 * cover Hebrew and are under the SIL Open Font License.
 */
export const FONTS: Record<FontId, FontEntry> = {
  amatic: { family: 'Amatic SC', file: 'AmaticSC.ttf' },
  suez: { family: 'Suez One', file: 'SuezOne.ttf' },
  rubik: { family: 'Rubik', file: 'Rubik.ttf' },
  frank: { family: 'Frank Ruhl Libre', file: 'FrankRuhlLibre.ttf' },
  secular: { family: 'Secular One', file: 'SecularOne.ttf' },
  karantina: { family: 'Karantina', file: 'Karantina.ttf' },
  heebo: { family: 'Heebo', file: 'Heebo.ttf' },
  assistant: { family: 'Assistant', file: 'Assistant.ttf' },
};

export const FONT_IDS = Object.keys(FONTS) as [FontId, ...FontId[]];

/** Three fonts per purpose, first one is the default. */
const FONTS_BY_PURPOSE: Record<PurposeCategory, [FontId, FontId, FontId]> = {
  GIFT: ['amatic', 'suez', 'rubik'],
  EVENT: ['frank', 'secular', 'amatic'],
  PERSONAL: ['rubik', 'karantina', 'secular'],
  BUSINESS: ['heebo', 'assistant', 'rubik'],
};

export function fontOptionsFor(category: PurposeCategory | null): FontId[] {
  return FONTS_BY_PURPOSE[category ?? 'PERSONAL'];
}

export function fontFile(id: FontId): string {
  return resolve(ASSETS_ROOT, 'fonts', FONTS[id].file);
}
