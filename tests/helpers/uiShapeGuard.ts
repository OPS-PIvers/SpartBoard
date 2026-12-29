import { expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

export const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../..'
);

export const toRel = (abs: string) =>
  relative(repoRoot, abs).split(sep).join('/');

export type Counts = Record<string, number>;

export const sourceFiles = (
  roots: string[],
  skip: string[] = [],
  pattern = /\.tsx$/
): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (skip.some((s) => rel === s || rel.startsWith(`${s}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (pattern.test(rel) && !/\.(test|spec|dev)\.tsx?$/.test(rel)) {
      out.push(rel);
    }
  };
  roots.forEach((root) => visit(join(repoRoot, root)));
  return out.sort();
};

const createSource = (rel: string, text: string): ts.SourceFile =>
  ts.createSourceFile(
    rel,
    text,
    ts.ScriptTarget.Latest,
    true,
    rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

const parsed = new Map<string, ts.SourceFile>();

export const parse = (rel: string, text?: string): ts.SourceFile => {
  if (text !== undefined) return createSource(rel, text);
  const known = parsed.get(rel);
  if (known) return known;
  const source = createSource(rel, readFileSync(join(repoRoot, rel), 'utf8'));
  parsed.set(rel, source);
  return source;
};

export const isAllowed = (node: ts.Node, marker: string): boolean => {
  const source = node.getSourceFile();
  const lines = source.text.split('\n');
  const { line } = source.getLineAndCharacterOfPosition(node.getStart());
  return `${lines[line - 1] ?? ''}${lines[line] ?? ''}`.includes(marker);
};

export const expectShrinkingBaseline = (
  baselinePath: string,
  envVar: string,
  current: Counts,
  advice: string
) => {
  const path = join(repoRoot, baselinePath);
  if (process.env[envVar] === '1') {
    const sorted = Object.fromEntries(
      Object.entries(current).sort(([a], [b]) => a.localeCompare(b))
    );
    writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
  }
  const baseline = JSON.parse(readFileSync(path, 'utf8')) as Counts;
  const grown = Object.entries(current)
    .filter(([key, n]) => n > (baseline[key] ?? 0))
    .map(([key, n]) => `${key}: ${n} (baseline ${baseline[key] ?? 0})`);
  const shrunk = Object.entries(baseline)
    .filter(([key, n]) => (current[key] ?? 0) < n)
    .map(([key]) => key);
  expect(grown, advice).toEqual([]);
  expect(
    shrunk,
    `Lower ${baselinePath} for these (run with ${envVar}=1). This list only shrinks.`
  ).toEqual([]);
};
