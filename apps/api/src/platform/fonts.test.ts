import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FONT_IDS, fontFile, fontOptionsFor } from './fonts.js';

describe('fonts', () => {
  it('ships a file for every font', () => {
    for (const id of FONT_IDS) {
      expect(existsSync(fontFile(id)), id).toBe(true);
    }
  });

  it('offers three fonts per purpose and a default when there is none', () => {
    expect(fontOptionsFor('BUSINESS')).toEqual(['heebo', 'assistant', 'rubik']);
    expect(fontOptionsFor(null)).toHaveLength(3);
  });
});
