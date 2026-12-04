import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests that need a real Postgres run separately, with `npm run test:db`.
    exclude: [...configDefaults.exclude, '**/*.db.test.ts'],
  },
});
