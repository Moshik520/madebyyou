/**
 * What a model call costs, in millionths of a dollar, from the usage the
 * provider reports. List prices as of December 2026, per million tokens.
 */

type ClaudePrice = { input: number; output: number; cacheRead: number };

const CLAUDE_PRICES: Record<string, ClaudePrice> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
};

// A model missing from the table is charged at the most expensive rate we
// might fall back to, so the budget errs towards stopping early.
const UNKNOWN_CLAUDE: ClaudePrice = { input: 8, output: 40, cacheRead: 0.2 };

// gpt-image-2.5-flare.
const IMAGE_PRICE = { textInput: 5, imageInput: 8, output: 30 };

/** What one call is assumed to cost before it runs, used to stop short of the cap. */
export const ESTIMATE_MICROS = {
  claude: 80_000,
  image: 30_000,
};

export type ClaudeUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

export function claudeCostMicros(model: string, usage: ClaudeUsage): number {
  const price =
    Object.entries(CLAUDE_PRICES).find(([id]) => model.startsWith(id))?.[1] ?? UNKNOWN_CLAUDE;

  // Writing to the cache costs a quarter more than plain input.
  const dollarsTimesMillion =
    usage.input_tokens * price.input +
    (usage.cache_creation_input_tokens ?? 0) * price.input * 1.25 +
    (usage.cache_read_input_tokens ?? 0) * price.cacheRead +
    usage.output_tokens * price.output;

  return Math.ceil(dollarsTimesMillion);
}

export type ImageUsage = {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { text_tokens?: number; image_tokens?: number };
};

export function imageCostMicros(usage: ImageUsage | null | undefined): number {
  if (!usage?.output_tokens) return ESTIMATE_MICROS.image;

  const details = usage.input_tokens_details;
  const imageIn = details?.image_tokens ?? 0;
  const textIn = details?.text_tokens ?? Math.max(0, (usage.input_tokens ?? 0) - imageIn);

  return Math.ceil(
    textIn * IMAGE_PRICE.textInput +
      imageIn * IMAGE_PRICE.imageInput +
      usage.output_tokens * IMAGE_PRICE.output,
  );
}

/** Whether a call assumed to cost `estimate` would take the spend past the cap. */
export function wouldExceed(spentMicros: number, estimateMicros: number, capMicros: number): boolean {
  return spentMicros + estimateMicros > capMicros;
}

export function dollarsToMicros(dollars: number): number {
  return Math.round(dollars * 1_000_000);
}
