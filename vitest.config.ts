import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Rules tests need the Firestore emulator; they run via `npm run test:rules`.
    include: process.env.RULES_TESTS ? ['tests/**/*.test.ts'] : ['src/**/*.test.ts'],
    testTimeout: 20_000,
  },
});
