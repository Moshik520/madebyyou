import { describe, expect, it } from 'vitest';
import { emptyBrief } from '../llm/types.js';
import { buildEditPrompt, buildImagePrompt } from './prompt-builder.js';

const brief = { ...emptyBrief, subject: 'a cartoon character', style: 'flat illustration' };

describe('buildEditPrompt', () => {
  it('words a pet photo as an animal, not a person', () => {
    const prompt = buildEditPrompt(brief, 'ANIMAL');

    expect(prompt).toContain('the animal in the attached photograph');
    expect(prompt).not.toContain('the person');
  });

  it('asks to keep a logo exactly, letters included', () => {
    expect(buildEditPrompt(brief, 'LOGO')).toContain('Keep every letter, symbol, shape');
  });

  it('keeps the likeness of a person', () => {
    expect(buildEditPrompt(brief, 'PERSON')).toContain("recognisable likeness");
  });
});

describe('product colour in the prompts', () => {
  const black = { name: 'שחור', hex: '#1c1c1c' };

  it('tells the image model what the print sits on', () => {
    expect(buildImagePrompt(brief, black)).toContain('printed on a dark product');
    expect(buildEditPrompt(brief, 'ANIMAL', black)).toContain('printed on a dark product');
  });

  it('leaves the prompt unchanged without a colour', () => {
    expect(buildImagePrompt(brief)).not.toContain('printed on');
  });
});
