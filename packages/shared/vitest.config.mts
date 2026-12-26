import { defineConfig } from 'vitest/config';

// Coverage gate: calculations ≥ 95 % (TestingStrategy §2, NFR-MNT-01).
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/**/index.ts'],
      reporter: ['text-summary', 'lcov'],
      thresholds: {
        'src/calculations/**': { lines: 95, branches: 95, functions: 95, statements: 95 },
        lines: 90,
        branches: 85,
        functions: 90,
        statements: 90,
      },
    },
  },
});
