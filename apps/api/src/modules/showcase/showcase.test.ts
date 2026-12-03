import { describe, expect, it } from 'vitest';
import { SHOWCASE_TEXT_MAX, sharePostSchema } from './showcase.schema.js';
import { publicName } from './public-name.js';

describe('publicName', () => {
  it('shows only the first name', () => {
    expect(publicName('דנה כהן')).toBe('דנה');
    expect(publicName('  Dana   Cohen ')).toBe('Dana');
  });

  it('shows no name when the customer gave none', () => {
    expect(publicName(null)).toBeNull();
    expect(publicName('   ')).toBeNull();
  });
});

describe('sharePostSchema', () => {
  it('trims the text and accepts a short paragraph', () => {
    expect(sharePostSchema.parse({ text: '  מתנה מושלמת לאבא  ' }).text).toBe('מתנה מושלמת לאבא');
  });

  it('rejects empty or overly long text', () => {
    expect(sharePostSchema.safeParse({ text: ' ' }).success).toBe(false);
    expect(sharePostSchema.safeParse({ text: 'א'.repeat(SHOWCASE_TEXT_MAX + 1) }).success).toBe(false);
  });
});
