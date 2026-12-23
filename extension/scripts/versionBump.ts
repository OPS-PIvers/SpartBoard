import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { compareVersions } from './webStore.ts';

export type Dist = Map<string, Buffer>;

export function readDist(dir: string): Dist {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
  return new Map(
    files.map((file) => [
      path.relative(dir, file).split(path.sep).join('/'),
      readFileSync(file),
    ])
  );
}

export const versionRose = (base: string, head: string) =>
  compareVersions(head, base) > 0;

const withoutVersion = (manifest: Buffer) => {
  const fields = JSON.parse(manifest.toString('utf8')) as Record<
    string,
    unknown
  >;
  delete fields.version;
  return fields;
};

function sameFile(file: string, before?: Buffer, after?: Buffer) {
  if (!before || !after) return false;
  if (file === 'manifest.json')
    return isDeepStrictEqual(withoutVersion(before), withoutVersion(after));
  return before.equals(after);
}

export const changedFiles = (base: Dist, head: Dist): string[] =>
  [...new Set([...base.keys(), ...head.keys()])]
    .filter((file) => !sameFile(file, base.get(file), head.get(file)))
    .sort();
