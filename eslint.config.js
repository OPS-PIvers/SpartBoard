import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readdirSync } from 'fs';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import reactRefreshPlugin from 'eslint-plugin-react-refresh';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';
import noComments from './eslint-rules/noComments.mjs';
import { createRequire } from 'module';

const __dirname = dirname(fileURLToPath(import.meta.url));
// eslint-plugin-react 7.37 calls APIs ESLint 10 removed: 'detect' crashes, and so would jsx-filename-extension, forward-ref-uses-ref and the jsx spacing rules.
const reactVersion = createRequire(import.meta.url)(
  'react/package.json'
).version;

const plcSubdirNames = readdirSync(join(__dirname, 'components/plc'), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const widgetPeerDirNames = readdirSync(join(__dirname, 'components/widgets'), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory() && entry.name !== 'WidgetLayout')
  .map((entry) => entry.name)
  .sort();
const plcCrossSubdirRegex =
  '^(\\.\\./)+(' + [...plcSubdirNames, 'sections'].join('|') + ')(/.*)?$';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'dist-ssr',
      'dist-devpreview',
      '.claude',
      'node_modules',
      '.pnpmfile.cjs',
      '**/*.config.js',
      '**/*.config.ts',
      'scripts',
      '.github/scripts',
      'functions',
      'remotion',
      'eslint-rules',
      'extension',
      'tests/fixtures/eslintWorkerMemoryProbe.mjs',
      'coverage',
      '.agents',
      '.gemini',
      '.claude',
      '.pnpm-store',
    ],
  },
  js.configs.recommended,
  noComments,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: __dirname,
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
      'react-refresh': reactRefreshPlugin,
    },
    settings: {
      react: {
        version: reactVersion,
      },
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      ...reactPlugin.configs['jsx-runtime'].rules,
      'react/prop-types': 'off', // TypeScript handles prop validation
      'react/react-in-jsx-scope': 'off', // Not needed in React 19
      'react/jsx-no-target-blank': 'error',

      ...reactHooksPlugin.configs.recommended.rules,

      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],

      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': [
        'error',
        {
          checksVoidReturn: false,
        },
      ],
      '@typescript-eslint/restrict-template-expressions': [
        'warn',
        {
          allowNumber: true,
          allowBoolean: true,
          allowNullish: true,
        },
      ],
      '@typescript-eslint/prefer-nullish-coalescing': 'warn',
      '@typescript-eslint/no-empty-function': 'warn',

      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'error',
      'prefer-const': 'error',
      'no-var': 'error',

      'no-restricted-syntax': [
        'error',
        ...[
          "CallExpression[callee.object.name='Array'][callee.property.name='from'][arguments.0.type='ObjectExpression'] > :function JSXOpeningElement[name.name='button']",
          "CallExpression[callee.property.name='map'][callee.object.callee.object.name='Array'][callee.object.callee.property.name='from'] > :function JSXOpeningElement[name.name='button']",
          "CallExpression[callee.property.name='map'][callee.object.type='ArrayExpression'][callee.object.elements.9.raw=/^[0-9]+$/] > :function JSXOpeningElement[name.name='button']",
        ].map((selector) => ({
          selector,
          message:
            'One button per number in a range is not a number picker. Use a <select> for a short fixed list or <input type="number">; see components/CLAUDE.md "Picking a number".',
        })),
      ],
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\.\\./',
              caseSensitive: true,
              message:
                "Use the '@/' alias instead of a relative '../' import in tests (see D4 in docs/routines/unifier.md).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['tests/**', '**/*.test.{ts,tsx}', 'components/dev/**'],
    rules: {
      complexity: ['error', 20],
      'max-depth': ['error', 4],
    },
  },
  {
    files: ['components/common/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\.\\./\\.\\./',
              caseSensitive: true,
              message:
                "Use the '@/' alias instead of a multi-level '../../' import in components/common (see D4 in docs/routines/unifier.md).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['components/plc/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: plcCrossSubdirRegex,
              caseSensitive: true,
              message:
                "Cross-subdirectory plc import — use '@/components/plc/<dir>/...' instead of a relative path that escapes this subdirectory (see D4 in docs/routines/unifier.md).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['components/widgets/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '^(\\.\\./)+(' +
                [...widgetPeerDirNames, 'monitor', 'present'].join('|') +
                ')(/.*)?$',
              caseSensitive: true,
              message:
                "Cross-subdirectory widgets import — use the '@/components/widgets/...' alias instead of a relative path that escapes this widget's own directory (see D4 in docs/routines/unifier.md).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['components/admin/Organization/views/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(\\.\\./)+(components|lib|types)(/.*)?$',
              caseSensitive: true,
              message:
                "Cross-subdirectory Organization import — use '@/components/admin/Organization/...' instead of a relative path that escapes this view's own directory (see D4 in docs/routines/unifier.md).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['components/settings/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(\\.\\./){2,}|^\\.\\./[^/]+/',
              caseSensitive: true,
              message:
                "Cross-subdirectory settings-drawer import — use '@/components/settings/...' instead of a relative path that escapes this directory (see D4 in docs/routines/unifier.md).",
            },
          ],
        },
      ],
    },
  },
  prettierConfig
);
