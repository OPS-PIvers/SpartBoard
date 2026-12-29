import { existsSync, readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { lintCommands } from './lintFast.mjs';
import { OXLINT_REACT_COMPILER_RULES } from './lintRules.mjs';

type Severity = [number | string, ...unknown[]];
type Overrides = { files: string[]; rules: Record<string, unknown> }[];

const oxlint = JSON.parse(readFileSync('.oxlintrc.json', 'utf8')) as {
  rules: Record<string, unknown>;
  overrides: Overrides;
};
const rulesFor = async (config: string) => {
  const eslint = new ESLint({ overrideConfigFile: config });
  const { rules } = (await eslint.calculateConfigForFile(
    'components/widgets/ClockWidget/Widget.tsx'
  )) as { rules: Record<string, Severity> };
  return Object.keys(rules).filter((name) => rules[name][0] !== 0);
};
const NO_OXLINT_OPTION = ['react-hooks/config', 'react-hooks/gating'];

describe('fast app lint', () => {
  it('leaves no rule of the full lint without an owner', async () => {
    const [full, fast] = await Promise.all([
      rulesFor('eslint.config.js'),
      rulesFor('eslint.fast.config.js'),
    ]);
    const moved = full.filter((name) => !fast.includes(name));
    expect(moved.length).toBeGreaterThan(30);
    const inOxlint = (name: string) =>
      name
        .replace('@typescript-eslint/', 'typescript/')
        .replace('react-hooks/', 'react/') in oxlint.rules;
    expect(
      moved.filter(
        (name) => !inOxlint(name) && !NO_OXLINT_OPTION.includes(name)
      )
    ).toEqual([]);
  }, 30000);

  it('moves only type-aware and React Compiler rules', async () => {
    const typed = Object.keys(tseslint.configs.disableTypeChecked.rules ?? {});
    const fast = await rulesFor('eslint.fast.config.js');
    expect(
      [...typed, ...OXLINT_REACT_COMPILER_RULES].filter((name) =>
        fast.includes(name)
      )
    ).toEqual([]);
    expect(fast).toEqual(
      expect.arrayContaining([
        'local/no-comments',
        'no-restricted-syntax',
        'react-hooks/exhaustive-deps',
        '@typescript-eslint/no-unused-vars',
      ])
    );
  }, 30000);

  it('names only files that exist in its per-file exceptions', () => {
    const files = oxlint.overrides
      .flatMap((entry) => entry.files)
      .filter((file) => !file.includes('*'));
    expect(files.filter((file) => !existsSync(file))).toEqual([]);
  });

  it('spreads a whole-app run over workers but not a small one', () => {
    const eslint = (files: string[], cores: number) =>
      lintCommands(files, cores)[1].args;
    expect(eslint([], 4)).toContain('--concurrency');
    expect(eslint(['a.ts'], 4)).not.toContain('--concurrency');
    expect(eslint([], 2)).not.toContain('--concurrency');
  });
});
