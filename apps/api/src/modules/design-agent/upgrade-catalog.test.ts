import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '../../platform/fonts.js';
import type { TextLayer } from '../../platform/compositor.js';
import { UPGRADE_STYLES, applyTextLayout, buildUpgradePrompt, resolvePicks } from './upgrade-catalog.js';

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

describe('applyTextLayout', () => {
  const layer: TextLayer = {
    id: 'a',
    content: 'לאבא',
    font: 'rubik',
    color: '#111111',
    x: 0.5,
    y: 0.9,
    size: 0.1,
    effect: 'none',
    effectColor: '#ffffff',
  };

  it('moves and resizes a box the way the agent suggested', () => {
    const [moved] = applyTextLayout([layer], [{ layerId: 'a', x: 0.3, y: 0.15, size: 0.2 }]);
    expect(moved).toMatchObject({ x: 0.3, y: 0.15, size: 0.2, content: 'לאבא' });
  });

  it('keeps the text inside the print area and readable, whatever the agent returned', () => {
    const [moved] = applyTextLayout([layer], [{ layerId: 'a', x: -1, y: 4, size: 2 }]);
    expect(moved).toMatchObject({ x: 0.05, y: 0.95, size: 0.4 });
  });

  it('leaves boxes the agent did not mention where they were', () => {
    expect(applyTextLayout([layer], [{ layerId: 'other', x: 0.1, y: 0.1, size: 0.1 }])).toEqual([layer]);
  });
});
