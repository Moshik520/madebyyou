import type { FontId } from './api';
import './fonts.css';

/**
 * The browser loads the very files the server prints with (served from
 * /assets/fonts), so the editor preview and the print file use the same font.
 */
export const FONT_FAMILY: Record<FontId, string> = {
  amatic: "'mby-amatic', cursive",
  suez: "'mby-suez', serif",
  rubik: "'mby-rubik', sans-serif",
  frank: "'mby-frank', serif",
  secular: "'mby-secular', sans-serif",
  karantina: "'mby-karantina', sans-serif",
  heebo: "'mby-heebo', sans-serif",
  assistant: "'mby-assistant', sans-serif",
};

export const FONT_NAME: Record<FontId, string> = {
  amatic: 'Amatic SC',
  suez: 'Suez One',
  rubik: 'Rubik',
  frank: 'Frank Ruhl Libre',
  secular: 'Secular One',
  karantina: 'Karantina',
  heebo: 'Heebo',
  assistant: 'Assistant',
};
