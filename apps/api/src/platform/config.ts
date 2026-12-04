import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  PAYMENT_PROVIDER: z.enum(['mock']).default('mock'),
  LLM_PROVIDER: z.enum(['agent-sdk', 'anthropic', 'mock']).default('agent-sdk'),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  LLM_MODEL: z.string().min(1).default('claude-opus-5-5'),
  IMAGE_PROVIDER: z.enum(['mock', 'openai']).default('mock'),
  OPENAI_API_KEY: z.string().min(1).optional(),
  IMAGE_QUALITY: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('low'),

  // Per approved user, over a rolling 24 hours. Only real model calls count.
  DAILY_MESSAGE_LIMIT: z.coerce.number().int().positive().default(40),
  DAILY_IMAGE_LIMIT: z.coerce.number().int().positive().default(20),
  // Each round is three images, so this caps upgrades per design.
  UPGRADE_ROUNDS_PER_DESIGN: z.coerce.number().int().nonnegative().default(2),

  // The chat is open to everyone. Everyone the admin has not approved, signed
  // in or not, shares this budget: what all of them together may spend on
  // model calls over a rolling 24 hours.
  SHARED_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(1),
  // Raises every rate limit at once. Only for test runs that are not about
  // rate limits, such as the E2E suite, which registers a user per test.
  RATE_LIMIT_MULTIPLIER: z.coerce.number().int().positive().default(1),
  // Anonymous sessions cost nothing to open, but a script could open millions.
  GUESTS_PER_HOUR: z.coerce.number().int().positive().default(60),
});

const parsed = envSchema
  .refine(
    (env) => env.LLM_PROVIDER !== 'anthropic' || Boolean(env.ANTHROPIC_API_KEY),
    {
      message: 'ANTHROPIC_API_KEY is required when LLM_PROVIDER is "anthropic"',
      path: ['ANTHROPIC_API_KEY'],
    },
  )
  .refine(
    (env) => env.IMAGE_PROVIDER !== 'openai' || Boolean(env.OPENAI_API_KEY),
    {
      message: 'OPENAI_API_KEY is required when IMAGE_PROVIDER is "openai"',
      path: ['OPENAI_API_KEY'],
    },
  )
  .safeParse(process.env);


if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(JSON.stringify(z.treeifyError(parsed.error), null, 2));
  process.exit(1);
}

export const config = parsed.data;
