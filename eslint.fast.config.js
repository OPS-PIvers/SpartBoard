import tseslint from 'typescript-eslint';
import full from './eslint.config.js';
import { OXLINT_REACT_COMPILER_RULES } from './scripts/lintRules.mjs';

const off = (names) => Object.fromEntries(names.map((name) => [name, 'off']));

export default [
  ...full,
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  {
    files: ['**/*.{ts,tsx,mts,js,mjs,jsx}'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: off(OXLINT_REACT_COMPILER_RULES),
  },
];
