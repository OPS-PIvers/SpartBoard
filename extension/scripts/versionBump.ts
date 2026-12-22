import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import type { BundleSource } from './bundleSources.ts';
import { compareVersions } from './webStore.ts';

export const MANIFEST_PATH = 'extension/manifest.json';

export type ReadSource = (file: string) => string | null;

const emitted = (file: string, source: string) =>
  ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
      removeComments: true,
    },
  }).outputText;

const pick = (source: string, keys: string[]) => {
  const json = JSON.parse(source) as Record<string, unknown>;
  return keys.map((key) => json[key]);
};

function shipsDifferently(
  { path: file, jsonKeys }: BundleSource,
  before: string | null,
  after: string | null
) {
  if (before === null || after === null) return true;
  if (jsonKeys && !jsonKeys.includes('default'))
    return !isDeepStrictEqual(pick(before, jsonKeys), pick(after, jsonKeys));
  if (/\.tsx?$/.test(file))
    return emitted(file, before) !== emitted(file, after);
  return before !== after;
}

export function changesNeedingBump({
  changed,
  sources,
  readBase,
  readHead,
}: {
  changed: string[];
  sources: BundleSource[];
  readBase: ReadSource;
  readHead: ReadSource;
}): { version: string; files: string[] } {
  const manifest = (read: ReadSource) =>
    JSON.parse(read(MANIFEST_PATH) ?? '{}') as Record<string, unknown>;
  const { version: baseVersion, ...base } = manifest(readBase);
  const { version: headVersion, ...head } = manifest(readHead);
  const version = String(headVersion);
  if (compareVersions(version, String(baseVersion)) > 0)
    return { version, files: [] };

  const bundled = new Map(sources.map((source) => [source.path, source]));
  const files = changed.filter((file) => {
    if (file === MANIFEST_PATH) return !isDeepStrictEqual(base, head);
    const source = bundled.get(file);
    return (
      source !== undefined &&
      shipsDifferently(source, readBase(file), readHead(file))
    );
  });
  return { version, files };
}
