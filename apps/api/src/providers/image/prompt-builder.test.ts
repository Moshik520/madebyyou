import { describe, expect, it } from 'vitest';
import { emptyBrief } from '../llm/types.js';
import { buildEditPrompt } from './prompt-builder.js';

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
