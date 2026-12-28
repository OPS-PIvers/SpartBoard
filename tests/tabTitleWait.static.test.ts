import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '..');

const isTitleCheck = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) &&
  node.expression.getText() === 'expect' &&
  node.arguments[0]?.getText() === 'document.title';

const awaitsBefore = (fn: ts.Node, end: number): boolean => {
  let found = false;
  const visit = (node: ts.Node) => {
    if (found || node.getStart() >= end) return;
    if (ts.isAwaitExpression(node) && node.end <= end) found = true;
    else if (node === fn || !ts.isFunctionLike(node))
      ts.forEachChild(node, visit);
  };
  visit(fn);
  return found;
};

const unwaitedTitleChecks = (source: string): number[] => {
  const file = ts.createSourceFile(
    'sample.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (isTitleCheck(node)) {
      let fn: ts.Node = node;
      while (fn.parent && !ts.isFunctionLike(fn)) fn = fn.parent;
      if (awaitsBefore(fn, node.getStart()))
        lines.push(
          file.getLineAndCharacterOfPosition(node.getStart()).line + 1
        );
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
};

describe('tab title checks', () => {
  it('flags a title read right after an awaited render, and accepts a wait', () => {
    const body = (check: string) =>
      `it('x', async () => { render(<Page />); await screen.findByText('a'); ${check} });`;
    expect(
      unwaitedTitleChecks(body("expect(document.title).toBe('A');"))
    ).toEqual([1]);
    expect(
      unwaitedTitleChecks(
        body("await waitFor(() => expect(document.title).toBe('A'));")
      )
    ).toEqual([]);
    expect(
      unwaitedTitleChecks(
        "it('x', () => { render(<Page />); expect(document.title).toBe('A'); });"
      )
    ).toEqual([]);
  });

  it('waits for the tab title, which an effect sets after the text appears', () => {
    const files = execFileSync(
      'git',
      [
        'grep',
        '-lF',
        '--untracked',
        'expect(document.title)',
        '--',
        '*.test.tsx',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    )
      .trim()
      .split('\n');
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      unwaitedTitleChecks(readFileSync(resolve(repoRoot, file), 'utf8')).map(
        (line) => `${file}:${line}`
      )
    );
    expect(
      found,
      'Wrap it: await waitFor(() => expect(document.title).toBe(...)). Read once, it fails now and then in CI.'
    ).toEqual([]);
  });
});
