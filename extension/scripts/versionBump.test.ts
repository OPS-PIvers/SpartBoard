import { describe, expect, it } from 'vitest';
import type { BundleSource } from './bundleSources.ts';
import { createBundleSources } from './bundleSources.ts';
import { changesNeedingBump, MANIFEST_PATH } from './versionBump.ts';

const manifest = (version: string, extra: object = {}) =>
  JSON.stringify({ name: 'SpartBoard', version, ...extra });

const sources: BundleSource[] = [
  { path: 'extension/src/handler.ts' },
  { path: 'locales/en.json', jsonKeys: ['tours'] },
  { path: 'extension/fonts/a.woff2' },
];

function run(
  base: Record<string, string>,
  head: Record<string, string>,
  changed = Object.keys(head)
) {
  const before = { [MANIFEST_PATH]: manifest('0.1.9'), ...base };
  const after: Record<string, string> = { ...before, ...head };
  return changesNeedingBump({
    changed,
    sources,
    readBase: (file) => (before as Record<string, string>)[file] ?? null,
    readHead: (file) => after[file] ?? null,
  }).files;
}

const handler = 'extension/src/handler.ts';
const code = { [handler]: 'export const a = 1;\n' };
const edited = { [handler]: 'export const a = 2;\n' };

describe('changesNeedingBump', () => {
  it('names a bundled file changed without a bump', () => {
    expect(run(code, edited)).toEqual([handler]);
  });

  it('passes once the version rises', () => {
    expect(
      run(code, { ...edited, [MANIFEST_PATH]: manifest('0.1.10') })
    ).toEqual([]);
  });

  it('does not accept a lower version', () => {
    expect(
      run(code, { ...edited, [MANIFEST_PATH]: manifest('0.1.8') })
    ).toEqual([handler]);
  });

  it('passes app-only and dependency-only changes', () => {
    expect(
      run({}, { 'components/App.tsx': 'x', 'pnpm-lock.yaml': 'y' })
    ).toEqual([]);
  });

  it('passes a type-only or comment-only edit', () => {
    expect(
      run(code, {
        [handler]:
          '// note\nexport interface B { c: string }\n' + code[handler],
      })
    ).toEqual([]);
  });

  it('compares only the locale keys the bundle uses', () => {
    const en = (tours: string, other: string) => ({
      'locales/en.json': JSON.stringify({ tours, other }),
    });
    expect(run(en('a', 'b'), en('a', 'c'))).toEqual([]);
    expect(run(en('a', 'b'), en('z', 'b'))).toEqual(['locales/en.json']);
  });

  it('flags an added or changed shipped asset', () => {
    expect(run({}, { 'extension/fonts/a.woff2': 'bytes' })).toEqual([
      'extension/fonts/a.woff2',
    ]);
  });

  it('flags a manifest field other than the version', () => {
    expect(
      run({}, { [MANIFEST_PATH]: manifest('0.1.9', { permissions: ['tabs'] }) })
    ).toEqual([MANIFEST_PATH]);
  });
});

describe('createBundleSources', () => {
  it('lists modules that render code, outside node_modules', () => {
    const collected = createBundleSources('/repo');
    const hook = collected.plugin.generateBundle as unknown as (
      options: unknown,
      bundle: unknown
    ) => void;
    const module = (
      renderedLength: number,
      renderedExports: string[] = []
    ) => ({
      renderedLength,
      renderedExports,
    });
    hook(null, {
      'a.js': {
        type: 'chunk',
        modules: {
          '/repo/types.ts': module(3, ['KEYS']),
          '/repo/typesOnly.ts': module(0),
          '/repo/x.css?inline': module(9, ['default']),
          '/repo/locales/en.json': module(9, ['tours']),
          '/repo/node_modules/react/index.js': module(9),
          '\0virtual': module(9),
        },
      },
    });
    expect(collected.list()).toEqual([
      { path: 'locales/en.json', jsonKeys: ['tours'] },
      { path: 'types.ts' },
      { path: 'x.css' },
    ]);
  });
});
