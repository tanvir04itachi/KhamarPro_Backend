import { type Config } from 'jest';

/**
 * Jest projects (TestingStrategy §1): unit (src/**\/*.spec.ts), integration (a throwaway database on
 * the local PostgreSQL, see test/helpers/test-database.ts) and e2e (HTTP through Nest).
 * @khamarpro/shared maps to its TypeScript source so tests never need a fresh build of the package.
 */
const shared: Config = {
  rootDir: '.',
  moduleFileExtensions: ['ts', 'js', 'json'],
  testEnvironment: 'node',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  moduleNameMapper: {
    '^@khamarpro/shared$': '<rootDir>/packages/shared/src/index.ts',
  },
};

const config: Config = {
  coverageDirectory: 'coverage',
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/**/index.ts'],
  projects: [
    {
      ...shared,
      displayName: 'unit',
      testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/test/unit/**/*.spec.ts'],
    },
    {
      ...shared,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/integration/**/*.int-spec.ts'],
      setupFilesAfterEnv: ['<rootDir>/test/setup/integration.ts'],
    },
    {
      ...shared,
      displayName: 'e2e',
      testMatch: ['<rootDir>/test/e2e/**/*.e2e-spec.ts'],
      setupFilesAfterEnv: ['<rootDir>/test/setup/e2e.ts'],
    },
  ],
};

export default config;
