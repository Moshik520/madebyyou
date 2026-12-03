import { z } from 'zod';
import { logger } from '../../platform/logger.js';
import { extractJsonObject } from './json-extract.js';
import { buildIntakePrompt, buildTurnPrompt } from './system-prompt.js';
import { agentTurnSchema, intakeSchema, type LLMProvider } from './types.js';

/**
 * Local development only: runs the agent through Claude Code with the
 * developer's own login, so trying the conversation costs nothing extra.
 * The server uses anthropic-api.provider.ts instead.
 */
async function askModel(prompt: string): Promise<string> {
  // Imported here instead of at module load, so the package can sit in
  // devDependencies and stay out of the runtime image (about 230MB).
  const { query } = await import('@anthropic-ai/claude-agent-sdk');

  let raw = '';

  for await (const message of query({
    prompt,
    options: {
      allowedTools: [],     // reasoning only — no file or shell access
      permissionMode: 'default',
      maxTurns: 1,
    },
  })) {
    if (message.type === 'result' && message.subtype === 'success') {
      raw = message.result;
    }
  }

  return raw;
}

function parse<T>(raw: string, schema: z.ZodType<T>): T | null {
  let parsed: unknown;

  try {
    parsed = extractJsonObject(raw);
  } catch {
    logger.warn({ raw: raw.slice(0, 800) }, 'agent output was not parseable JSON');
    return null;
  }

  const result = schema.safeParse(parsed);

  if (!result.success) {
    logger.warn(
      { issues: z.treeifyError(result.error), parsed },
      'agent output failed schema validation',
    );
    return null;
  }

  return result.data;
}

/**
 * The Agent SDK has no structured outputs, so the schema goes into the prompt
 * and the answer is parsed and validated here, with one retry.
 */
async function ask<T>(prompt: string, schema: z.ZodType<T>): Promise<T> {
  const withFormat = `${prompt}

החזר **רק** אובייקט JSON יחיד, בלי טקסט לפניו או אחריו, לפי ה-JSON Schema הזה:
${JSON.stringify(z.toJSONSchema(schema))}`;

  const first = parse(await askModel(withFormat), schema);
  if (first) return first;

  logger.warn('agent returned invalid JSON, retrying once');

  const second = parse(
    await askModel(`${withFormat}\n\nהתשובה הקודמת שלך לא הייתה JSON תקין לפי הסכמה.`),
    schema,
  );
  if (second) return second;

  throw new Error('LLM returned invalid JSON twice');
}

export const agentSdkProvider: LLMProvider = {
  name: 'claude-agent-sdk',

  runIntake(input) {
    return ask(
      `${buildIntakePrompt(input.product)}\n\n## תשובת הלקוח\n\n${input.userMessage}`,
      intakeSchema,
    );
  },

  runTurn(input) {
    return ask(buildTurnPrompt(input), agentTurnSchema);
  },

  // The prompt-only interface cannot pass a picture, so locally these two fall
  // back to safe defaults. The API provider looks at the image.
  classifyImage: () => Promise.resolve('OTHER'),
  // Keeps the text where the customer put it.
  pickUpgrades: (input) =>
    Promise.resolve(
      (input.fixedStyles ?? input.options.slice(0, 3).map((option) => option.id)).map((id) => ({
        id,
        textLayout: [],
      })),
    ),
};
