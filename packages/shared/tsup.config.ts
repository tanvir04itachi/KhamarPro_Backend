import { defineConfig } from 'tsup';

// dist/index.cjs (backend), dist/index.mjs (web, Android/Metro), dist/index.d.ts (SharedPackage §2).
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['cjs', 'esm'],
  outExtension: ({ format }) => ({ js: format === 'cjs' ? '.cjs' : '.mjs' }),
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2020',
  treeshake: true,
});
