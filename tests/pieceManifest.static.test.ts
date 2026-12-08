import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  PIECE_EXEMPTIONS,
  PIECE_MANIFEST,
  type PieceManifestEntry,
} from '@/config/pieceManifest';

// Fails when a shared component anywhere in components/common has no Playground Piece entry and no written exemption (UI_PLAYGROUND.md D17).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COMMON = 'components/common';

const EXPORT_RE =
  /^export\s+(?:const|function|default\s+function|class)\s+([A-Z][A-Za-z0-9_]*[a-z][A-Za-z0-9_]*)/gm;

// Every .tsx under components/common, subfolders included: a shared piece in library/ counts too.
const componentFiles = (dir: string): string[] =>
  readdirSync(join(repoRoot, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? componentFiles(`${dir}/${e.name}`)
      : e.name.endsWith('.tsx') && !/\.(test|spec|dev)\.tsx$/.test(e.name)
        ? [`${dir}/${e.name}`]
        : []
  );

const sharedExports = (): Map<string, string> => {
  const found = new Map<string, string>();
  for (const file of componentFiles(COMMON)) {
    const src = readFileSync(join(repoRoot, file), 'utf8');
    for (const m of src.matchAll(EXPORT_RE)) {
      // A name exported twice is ambiguous; the manifest must point at one file.
      if (found.has(m[1]) && found.get(m[1]) !== file)
        found.set(m[1], `${found.get(m[1])} | ${file}`);
      else found.set(m[1], file);
    }
  }
  return found;
};

const entries = Object.entries(PIECE_MANIFEST) as [
  string,
  PieceManifestEntry,
][];

describe('Piece manifest', () => {
  const exportsByName = sharedExports();

  it('lists or exempts every shared component', () => {
    const missing = [...exportsByName.keys()].filter(
      (name) => !(name in PIECE_MANIFEST) && !(name in PIECE_EXEMPTIONS)
    );
    expect(
      missing,
      `Add each to PIECE_MANIFEST in config/pieceManifest.ts (name, props, defaults, size) and a renderer in components/playground/ComponentPiece.tsx, or to PIECE_EXEMPTIONS with a one-line reason it can't be a Playground Piece.`
    ).toEqual([]);
  });

  it('names a real export in the file it points at', () => {
    const wrong = entries
      .filter(([name, entry]) => exportsByName.get(name) !== entry.file)
      .map(([name, entry]) => `${name} -> ${entry.file}`);
    expect(wrong).toEqual([]);
  });

  it('has no stale exemptions', () => {
    const stale = Object.keys(PIECE_EXEMPTIONS).filter(
      (name) => !exportsByName.has(name) || name in PIECE_MANIFEST
    );
    expect(stale, 'Remove these from PIECE_EXEMPTIONS.').toEqual([]);
  });

  it('gives every editable prop a default and every default a prop', () => {
    const problems = entries.flatMap(([name, entry]) => {
      const propNames = entry.props.map((p) => p.name);
      const defaults = Object.keys(entry.defaults);
      return [
        ...propNames
          .filter((p) => !defaults.includes(p))
          .map((p) => `${name}.${p} has no default`),
        ...defaults
          .filter((d) => !propNames.includes(d))
          .map((d) => `${name}.${d} is not an editable prop`),
        ...entry.props
          .filter(
            (p) =>
              p.kind === 'choice' &&
              !p.options.includes(String(entry.defaults[p.name]))
          )
          .map((p) => `${name}.${p.name} default is not an option`),
      ];
    });
    expect(problems).toEqual([]);
  });
});
