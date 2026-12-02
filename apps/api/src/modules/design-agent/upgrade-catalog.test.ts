import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '../../platform/fonts.js';
import { UPGRADE_STYLES, buildUpgradePrompt, resolvePicks } from './upgrade-catalog.js';

describe('the upgrade catalog', () => {
  it('has unique ids and known fonts', () => {
    const ids = UPGRADE_STYLES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const style of UPGRADE_STYLES) {
      expect(FONT_IDS).toContain(style.font);
      expect(style.textColor).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('tells the image model to leave the artwork alone', () => {
    const prompt = buildUpgradePrompt(UPGRADE_STYLES[0]);
    expect(prompt.startsWith('Keep the attached artwork exactly as it is')).toBe(true);
  });
});

describe('resolvePicks', () => {
  it('keeps valid picks in order', () => {
    expect(resolvePicks(['sticker', 'polaroid', 'neon-glow']).map((s) => s.id)).toEqual([
      'sticker',
      'polaroid',
      'neon-glow',
    ]);
  });

  it('drops unknown and repeated ids and fills up to three', () => {
    const picks = resolvePicks(['sticker', 'made-up', 'sticker']);

    expect(picks).toHaveLength(3);
    expect(picks[0].id).toBe('sticker');
    expect(new Set(picks.map((s) => s.id)).size).toBe(3);
  });
});
