import { describe, expect, it } from 'vitest';
import {
  ESTIMATE_MICROS,
  claudeCostMicros,
  dollarsToMicros,
  imageCostMicros,
  wouldExceed,
} from './pricing.js';

describe('claudeCostMicros', () => {
  it('prices Opus 5.5 input and output tokens', () => {
    // 10,000 in at $4/M = $0.04, 1,000 out at $20/M = $0.02
    expect(claudeCostMicros('claude-opus-5-5', { input_tokens: 10_000, output_tokens: 1_000 })).toBe(60_000);
  });

  it('charges cache writes at a quarter more and cache reads cheaply', () => {
    const cost = claudeCostMicros('claude-opus-5-5', {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation_input_tokens: 1_000,
      cache_read_input_tokens: 10_000,
    });
    expect(cost).toBe(5_000 + 2_000);
  });

  it('charges an unknown model at the expensive rate', () => {
    const usage = { input_tokens: 1_000, output_tokens: 1_000 };
    expect(claudeCostMicros('claude-something-new', usage)).toBeGreaterThan(
      claudeCostMicros('claude-opus-5-5', usage),
    );
  });
});

describe('imageCostMicros', () => {
  it('prices text input, image input and output separately', () => {
    const cost = imageCostMicros({
      input_tokens: 1_100,
      output_tokens: 200,
      input_tokens_details: { text_tokens: 100, image_tokens: 1_000 },
    });
    // 100 x $5 + 1,000 x $8 + 200 x $30, per million
    expect(cost).toBe(500 + 8_000 + 6_000);
  });

  it('falls back to the estimate when usage is missing', () => {
    expect(imageCostMicros(undefined)).toBe(ESTIMATE_MICROS.image);
  });
});

describe('wouldExceed', () => {
  const cap = dollarsToMicros(1);

  it('lets a call through while it fits under the cap', () => {
    expect(wouldExceed(900_000, 80_000, cap)).toBe(false);
  });

  it('refuses a call that might take the spend past the cap', () => {
    expect(wouldExceed(950_000, 80_000, cap)).toBe(true);
  });

  it('refuses everything when the budget is zero', () => {
    expect(wouldExceed(0, 1, 0)).toBe(true);
  });
});
