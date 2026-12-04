import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import sharp from 'sharp';
import type { z } from 'zod';
import { config } from '../../platform/config.js';
import { AppError } from '../../platform/errors.js';
import { logger } from '../../platform/logger.js';
import { claudeCostMicros, ESTIMATE_MICROS } from '../pricing.js';
import { withSpend } from '../spend.js';
import {
  CLASSIFY_PROMPT,
  buildIntakePrompt,
  buildTurnContext,
  buildUpgradePickPrompt,
} from './system-prompt.js';
import {
  agentTurnSchema,
  imageClassificationSchema,
  intakeSchema,
  upgradePickSchema,
  type LLMProvider,
} from './types.js';

/** What the user sees when Claude cannot answer. The details go to the log. */
function unavailable(): AppError {
  return new AppError(
    503,
    'AGENT_UNAVAILABLE',
    'סוכן העיצוב לא זמין כרגע. נסו שוב בעוד רגע.',
  );
}

/**
 * If the model declines, the API can retry on a fallback model inside the same
 * call instead of failing the turn. Haiku has no server-side fallback, so the
 * parameter is only sent to the models that support it.
 */
function fallbackParams(model: string) {
  if (model.startsWith('claude-haiku')) return {};

  return {
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default' as const,
  };
}

// Created lazily so a project running on another provider never needs a key.
let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    if (!config.ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY is not set');
    }

    client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });
  }

  return client;
}

/**
 * Pictures go to the model at a size that is enough to judge what they show.
 * A 2048px upload would cost several times more tokens and tell it nothing new.
 */
async function imageBlock(image: Buffer): Promise<Anthropic.Beta.BetaImageBlockParam> {
  const small = await sharp(image)
    .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();

  return {
    type: 'image',
    source: { type: 'base64', media_type: 'image/png', data: small.toString('base64') },
  };
}

/**
 * One request with a structured reply. Structured outputs bind the reply to a
 * Zod schema, so there is no JSON to dig out of free text and no retry for
 * malformed output.
 */
async function ask<T>(
  label: string,
  schema: z.ZodType<T>,
  system: string | undefined,
  content: string | Anthropic.Beta.BetaContentBlockParam[],
): Promise<T> {
  const started = Date.now();

  let response;

  try {
    // Charged whether or not the answer turns out usable.
    response = await withSpend(
      `claude:${label}`,
      ESTIMATE_MICROS.claude,
      () =>
        getClient().beta.messages.parse({
          model: config.LLM_MODEL,
          max_tokens: 16000,
          ...(system ? { system } : {}),
          messages: [{ role: 'user', content }],
          // A short design chat does not need deep reasoning; low effort keeps
          // replies quick and cheap.
          output_config: {
            effort: 'low',
            format: betaZodOutputFormat(schema),
          },
          ...fallbackParams(config.LLM_MODEL),
        }),
      (r) => claudeCostMicros(r.model, r.usage),
    );
  } catch (error) {
    // The shared budget is full: the user gets that message as it is.
    if (error instanceof AppError) throw error;

    // A bad key, an outage or a rate limit: log what happened, tell the user
    // something they can act on.
    logger.error({ err: error, label }, 'claude request failed');
    throw unavailable();
  }

  logger.info(
    {
      label,
      model: response.model,
      ms: Date.now() - started,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      stopReason: response.stop_reason,
    },
    'claude call',
  );

  if (response.stop_reason === 'refusal' || !response.parsed_output) {
    logger.warn(
      { label, stopReason: response.stop_reason, stopDetails: response.stop_details },
      'claude returned no usable answer',
    );
    throw unavailable();
  }

  return response.parsed_output;
}

/**
 * Talks to Claude through the Messages API. This is the provider meant for the
 * server: a small HTTP client and a pay-per-use API key, where the Agent SDK
 * would start a full Claude Code process per turn.
 */
export const anthropicApiProvider: LLMProvider = {
  name: 'anthropic-api',

  runIntake(input) {
    return ask('intake', intakeSchema, buildIntakePrompt(input.product), input.userMessage);
  },

  runTurn(input) {
    return ask('turn', agentTurnSchema, input.systemPrompt, buildTurnContext(input));
  },

  async classifyImage(image) {
    const result = await ask('classify', imageClassificationSchema, undefined, [
      await imageBlock(image),
      { type: 'text', text: CLASSIFY_PROMPT },
    ]);

    return result.kind;
  },

  async pickUpgrades(input) {
    const result = await ask('upgrades', upgradePickSchema, undefined, [
      await imageBlock(input.image),
      { type: 'text', text: buildUpgradePickPrompt(input) },
    ]);

    return result.styles;
  },
};
