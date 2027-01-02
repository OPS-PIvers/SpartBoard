import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '..');

const WHOLE_TAG = /^\/<(\\\/\?)?\[\^[^\]]*\][*+]/;

const isTagStrip = (node: ts.Node): node is ts.CallExpression => {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression) ||
    !/^replace(All)?$/.test(node.expression.name.text)
  )
    return false;
  const [pattern, replacement] = node.arguments;
  return (
    !!pattern &&
    ts.isRegularExpressionLiteral(pattern) &&
    WHOLE_TAG.test(pattern.text) &&
    !!replacement &&
    ts.isStringLiteralLike(replacement) &&
    replacement.text === ''
  );
};

const repeatsUntilStable = (node: ts.Node): boolean => {
  for (let at = node.parent; at; at = at.parent) {
    if (
      ts.isWhileStatement(at) ||
      ts.isDoStatement(at) ||
      ts.isForStatement(at)
    )
      return true;
    if (ts.isFunctionLike(at)) return false;
  }
  return false;
};

const tagStrips = (source: string): number[] => {
  const file = ts.createSourceFile(
    'sample.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (isTagStrip(node) && !repeatsUntilStable(node))
      lines.push(
        file.getLineAndCharacterOfPosition(node.arguments[0].getStart()).line +
          1
      );
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
};

describe('stripping tags with a regex', () => {
  it('flags one pass that deletes tags, and accepts a split or a repeated pass', () => {
    expect(tagStrips("html.replace(/<[^>]*>/g, '');")).toEqual([1]);
    expect(tagStrips('html\n  .replace(/<\\/?[^>]+(>|$)/g, "");')).toEqual([2]);
    expect(tagStrips("html.split(/<[^>]*>/).join('');")).toEqual([]);
    expect(tagStrips("html.replace(/<[^>]*>/g, ' ');")).toEqual([]);
    expect(tagStrips("html.replace(/</g, '&lt;');")).toEqual([]);
    expect(
      tagStrips(
        "do { last = s; s = s.replace(/<[^>]*>/g, ''); } while (s !== last);"
      )
    ).toEqual([]);
  });

  it('never ships one, because CodeQL only reports it on the release PR', () => {
    const files = execFileSync(
      'git',
      [
        'grep',
        '-lE',
        '--untracked',
        '/<(\\\\/\\?)?\\[\\^',
        '--',
        '*.ts',
        '*.tsx',
        '*.mjs',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    )
      .trim()
      .split('\n')
      .filter(
        (file) =>
          file !== 'tests/tagStripRegex.static.test.ts' &&
          existsSync(resolve(repoRoot, file))
      );
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      tagStrips(readFileSync(resolve(repoRoot, file), 'utf8')).map(
        (line) => `${file}:${line}`
      )
    );
    expect(
      found,
      "CodeQL reports this as unsafe and blocks the release. Use html.split(/<[^>]*>/).join('') instead."
    ).toEqual([]);
  });
});
