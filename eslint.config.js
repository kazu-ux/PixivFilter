import globals from 'globals';
import pluginJs from '@eslint/js';
import tseslint from 'typescript-eslint';
import pluginReact from '@eslint-react/eslint-plugin';

export default [
  {
    ignores: [
      '.output/**',
      '.wxt/**',
      'test-results/**',
      'playwright-report/**',
      '.kilo/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,jsx,tsx}'],
  },
  // Global language options
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  // Core JavaScript & TypeScript configurations
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  // React configurations
  {
    ...pluginReact.configs.recommended,
    files: ['**/*.{jsx,tsx}'],
  },
];
