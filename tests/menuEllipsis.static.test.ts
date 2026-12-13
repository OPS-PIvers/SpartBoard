import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

// Menu and action labels never end in "…" or "..." (Paul, Nov 23: "Reopen…" reads as unfinished).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_ROOTS = ['components', 'hooks', 'utils', 'config', 'App.tsx'];
const SKIP_DIRS = ['components/dev', 'components/legal'];
const ACTION_PROPS = new Set(['onClick', 'onSelect', 'action', 'run']);
// Existing labels from before this guard; fixing them is AB-508. Never add to this list.
const KNOWN = new Set([
  'components/layout/BoardMenuHost.tsx::Change background…',
  'components/boardsModal/CollectionContextMenu.tsx::Save as Template…',
  'components/widgets/QuizWidget/components/QuizManager.tsx::Select students…',
  'components/widgets/QuizWidget/components/QuizManager.tsx::Share results with PLC…',
  'components/widgets/QuizWidget/components/useBankMenuActions.ts::Share with PLC…',
]);

const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');
const en = JSON.parse(
  readFileSync(join(repoRoot, 'locales/en.json'), 'utf8')
) as Record<string, unknown>;
const lookup = (key: string): string | null => {
  let node: unknown = en;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return null;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : null;
};

export const ENDS_IN_ELLIPSIS = /(?:…|\.\.\.)\s*$/;

const propName = (p: ts.ObjectLiteralElementLike): string | null =>
  p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
    ? p.name.text
    : null;

const labelText = (init: ts.Expression): string | null => {
  if (ts.isStringLiteralLike(init)) return init.text;
  if (ts.isTemplateExpression(init)) return init.getText().slice(1, -1);
  if (
    ts.isCallExpression(init) &&
    ts.isIdentifier(init.expression) &&
    init.expression.text === 't' &&
    init.arguments[0] &&
    ts.isStringLiteralLike(init.arguments[0])
  ) {
    const found = lookup(init.arguments[0].text);
    if (found !== null) return found;
    const fallback = init.arguments[1];
    if (fallback && ts.isStringLiteralLike(fallback)) return fallback.text;
    if (fallback && ts.isObjectLiteralExpression(fallback)) {
      const dv = fallback.properties.find(
        (p) => ts.isPropertyAssignment(p) && propName(p) === 'defaultValue'
      );
      if (dv && ts.isPropertyAssignment(dv)) return labelText(dv.initializer);
    }
  }
  return null;
};

export const ellipsisActionLabels = (sf: ts.SourceFile): string[] => {
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const names = node.properties.map(propName);
      if (names.some((n) => n !== null && ACTION_PROPS.has(n))) {
        for (const p of node.properties) {
          if (propName(p) !== 'label' || !ts.isPropertyAssignment(p)) continue;
          const text = labelText(p.initializer);
          if (text !== null && ENDS_IN_ELLIPSIS.test(text))
            out.push(text.trim());
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
};

const sourceFiles = (): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (SKIP_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (/\.tsx?$/.test(rel) && !/\.(test|spec)\.tsx?$/.test(rel)) {
      out.push(abs);
    }
  };
  for (const root of SCAN_ROOTS) visit(join(repoRoot, root));
  return out;
};

const parse = (code: string, name = 'x.tsx') =>
  ts.createSourceFile(
    name,
    code,
    ts.ScriptTarget.Latest,
    true,
    name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

describe('menu action labels', () => {
  const found = sourceFiles().flatMap((abs) =>
    ellipsisActionLabels(parse(readFileSync(abs, 'utf8'), abs)).map(
      (text) => `${toRel(abs)}::${text}`
    )
  );

  it('flags a trailing ellipsis only on labels of clickable items', () => {
    const hits = ellipsisActionLabels(
      parse(`const items = [
        { label: 'Reopen…', onClick: go },
        { label: \`Share \${n}...\`, onClick: go },
        { label: 'Syncing…', disabled: true },
        { label: 'Reopen', onClick: go },
        { label: 'Search…', placeholder: 'x' },
        { label: t('no.such.key', { defaultValue: 'Change it…' }), action: go },
        { label: t('no.such.key', 'Pick one...'), onSelect: go },
      ];`)
    );
    expect(hits).toEqual([
      'Reopen…',
      'Share ${n}...',
      'Change it…',
      'Pick one...',
    ]);
  });

  it('adds no menu or action label ending in "…" or "..." (drop the ellipsis)', () => {
    expect(found.filter((k) => !KNOWN.has(k))).toEqual([]);
  });

  it('has no stale known entries (delete fixed ones from KNOWN)', () => {
    expect([...KNOWN].filter((k) => !found.includes(k))).toEqual([]);
  });
});
