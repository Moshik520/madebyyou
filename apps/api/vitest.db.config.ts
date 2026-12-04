import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Locally the database settings come from .env; in CI they are set by the job.
if (existsSync('.env')) process.loadEnvFile('.env');

/** Tests that run against a real Postgres: `npm run test:db`. */
export default defineConfig({
  test: {
    include: ['src/**/*.db.test.ts'],
    // They share one database, so one file at a time.
    fileParallelism: false,
    env: {
      // A small, fixed cap, so the budget tests know exactly how many calls fit.
      SHARED_DAILY_BUDGET_USD: '0.5',
      // No real model is ever called from these tests.
      LLM_PROVIDER: 'mock',
      IMAGE_PROVIDER: 'mock',
    },
  },
});
