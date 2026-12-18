// ESLint 9 flat config (CodingStandards §1, §2, §11; SharedPackage §1).
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const NO_PARSE_FLOAT = {
  selector: "CallExpression[callee.name='parseFloat'], CallExpression[callee.property.name='parseFloat']",
  message:
    'Money, weight and ratios are decimal strings: use Decimal from @khamarpro/shared, not parseFloat.',
};
const NO_DEFAULT_EXPORT = {
  selector: 'ExportDefaultDeclaration',
  message: 'Use named exports only (CodingStandards §1).',
};
const NO_DATE_NOW = {
  selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
  message: 'Inject Clock instead of calling Date.now() (CodingStandards §2).',
};
const NO_NEW_DATE = {
  selector: "NewExpression[callee.name='Date'][arguments.length=0]",
  message:
    'Inject Clock instead of reading the wall clock with new Date(); business dates come from Dhaka helpers.',
};

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'coverage/**',
      '.storage/**',
      'packages/shared/dist/**',
      'packages/shared/coverage/**',
      'docs/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-syntax': ['error', NO_PARSE_FLOAT, NO_DEFAULT_EXPORT],
    },
  },
  {
    // The NestJS app reaches the shared package only through its package name.
    files: ['src/**/*.ts', 'test/**/*.ts', 'scripts/**/*.ts', 'prisma/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/packages/shared/**'], message: "Import from '@khamarpro/shared'." }] },
      ],
    },
  },
  {
    // Business code never reads the wall clock directly.
    files: ['src/modules/**/services/**/*.ts', 'src/modules/**/domain/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', NO_PARSE_FLOAT, NO_DEFAULT_EXPORT, NO_DATE_NOW, NO_NEW_DATE] },
  },
  {
    // packages/shared runs on Node, browsers and Hermes: pure, deterministic, no framework or Node APIs.
    files: ['packages/shared/src/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-syntax': ['error', NO_PARSE_FLOAT, NO_DEFAULT_EXPORT, NO_DATE_NOW, NO_NEW_DATE],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@nestjs/*', '@prisma/*', 'prisma'],
              message: 'packages/shared must not use NestJS or Prisma.',
            },
            {
              group: ['node:*', 'fs', 'path', 'crypto', 'os', 'buffer', 'process'],
              message: 'No Node-only APIs.',
            },
            {
              group: ['**/src/**', '../../*', '../../../*'],
              message: 'packages/shared never imports the backend.',
            },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'process', 'Buffer', 'window', 'document', 'Intl'],
    },
  },
  {
    // Config files that tools require to have a default export.
    files: ['packages/shared/tsup.config.ts', 'packages/shared/vitest.config.mts', 'jest.config.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['**/*.spec.ts', '**/*.int-spec.ts', '**/*.e2e-spec.ts', '**/*.test.ts', 'test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  prettier,
);
