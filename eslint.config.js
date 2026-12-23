import { defineConfig } from 'eslint/config';
import pluginJs from '@eslint/js';
import tseslint from 'typescript-eslint';
import pluginReact from '@eslint-react/eslint-plugin';

export default defineConfig([
  {
    ignores: [
      '.output/**',
      '.wxt/**',
      'test-results/**',
      'playwright-report/**',
      '.kilo/**',
    ],
  },
  pluginJs.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommended],
    rules: { '@typescript-eslint/no-unnecessary-condition': 'error' },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['tests/**'],
    extends: [tseslint.configs.recommendedTypeCheckedOnly],
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  // React configurations
  {
    ...pluginReact.configs.recommended,
    files: ['**/*.{jsx,tsx}'],
  },
]);
