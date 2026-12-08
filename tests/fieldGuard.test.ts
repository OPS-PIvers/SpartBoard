import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

// Blocks new handrolled text fields: use TextField, TextAreaField or NumberField from components/common/TextField.tsx.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = join(repoRoot, 'tests/fixtures/fieldGuardBaseline.json');
const SKIP = [
  'components/dev',
  'components/playground',
  'components/common/TextField.tsx',
  'components/common/fieldStyles.ts',
];
const TEXT_TYPES = new Set([
  'text',
  'number',
  'email',
  'url',
  'search',
  'tel',
  'password',
]);
const CLASS_CONST_RE =
  /^(input|field)(class|cls)\w*$|^(input|field)(_class)?$/i;
const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

interface Baseline {
  inputs: Record<string, number>;
  classConstants: Record<string, number>;
}

const sourceFiles = (): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (SKIP.some((d) => rel === d || rel.startsWith(`${d}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (/\.tsx?$/.test(rel) && !/\.(test|spec)\.tsx?$/.test(rel)) {
      out.push(abs);
    }
  };
  visit(join(repoRoot, 'components'));
  return out;
};

const parse = (text: string, tsx = true) =>
  ts.createSourceFile(
    'f.tsx',
    text,
    ts.ScriptTarget.Latest,
    true,
    tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

const typeOf = (el: ts.JsxOpeningLikeElement): string | null => {
  for (const attr of el.attributes.properties) {
    if (!ts.isJsxAttribute(attr) || attr.name.getText() !== 'type') continue;
    const init = attr.initializer;
    if (!init) return null;
    if (ts.isStringLiteral(init)) return init.text;
    if (
      ts.isJsxExpression(init) &&
      init.expression &&
      ts.isStringLiteralLike(init.expression)
    ) {
      return init.expression.text;
    }
    return null;
  }
  return 'text';
};

/** Counts raw text-like inputs and textareas in a source string. */
export const countRawFields = (text: string): number => {
  let n = 0;
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      if (tag === 'textarea') n += 1;
      else if (tag === 'input') {
        const type = typeOf(node);
        if (type === null || TEXT_TYPES.has(type)) n += 1;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(text));
  return n;
};

/** Counts consts named like a field class string (inputClass, FIELD, fieldClass...). */
export const countFieldClassConstants = (text: string): number => {
  let n = 0;
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      CLASS_CONST_RE.test(node.name.text) &&
      node.initializer &&
      (ts.isStringLiteralLike(node.initializer) ||
        ts.isTemplateExpression(node.initializer) ||
        ts.isCallExpression(node.initializer) ||
        ts.isBinaryExpression(node.initializer))
    ) {
      n += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(text));
  return n;
};

const scan = (): Baseline => {
  const inputs: Record<string, number> = {};
  const classConstants: Record<string, number> = {};
  for (const abs of sourceFiles()) {
    const text = readFileSync(abs, 'utf8');
    const rel = toRel(abs);
    const fields = abs.endsWith('.tsx') ? countRawFields(text) : 0;
    if (fields) inputs[rel] = fields;
    const consts = countFieldClassConstants(text);
    if (consts) classConstants[rel] = consts;
  }
  return { inputs, classConstants };
};

const sorted = (r: Record<string, number>) =>
  Object.fromEntries(Object.entries(r).sort(([a], [b]) => a.localeCompare(b)));

const problems = (
  current: Record<string, number>,
  baseline: Record<string, number>
) => ({
  grew: Object.entries(current)
    .filter(([f, n]) => n > (baseline[f] ?? 0))
    .map(([f, n]) => `${f}: ${baseline[f] ?? 0} -> ${n}`),
  stale: Object.entries(baseline)
    .filter(([f, n]) => (current[f] ?? 0) < n)
    .map(([f, n]) => `${f}: ${n} -> ${current[f] ?? 0}`),
});

describe('text field guard', () => {
  const current = scan();
  if (process.env.FIELD_GUARD_WRITE_BASELINE === '1') {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify({ inputs: sorted(current.inputs), classConstants: sorted(current.classConstants) }, null, 2)}\n`
    );
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Baseline;

  it('counts raw text inputs and textareas, and ignores other input types', () => {
    expect(
      countRawFields(
        `const a = <div><input value="" /><textarea /><input type="email" /><input type={'number'} /><input type="checkbox" /><input type="range" /></div>;`
      )
    ).toBe(4);
  });

  it('counts consts named like field class strings', () => {
    expect(
      countFieldClassConstants(
        "const inputClass = 'a'; const fieldClass = `b ${x}`; const other = 'c';"
      )
    ).toBe(2);
  });

  it('adds no new raw text field (use TextField, TextAreaField or NumberField from components/common/TextField.tsx)', () => {
    expect(problems(current.inputs, baseline.inputs).grew).toEqual([]);
  });

  it('adds no new field class constant (use fieldClass from components/common/fieldStyles.ts)', () => {
    expect(
      problems(current.classConstants, baseline.classConstants).grew
    ).toEqual([]);
  });

  it('has no stale baseline entries (rerun with FIELD_GUARD_WRITE_BASELINE=1 after a migration)', () => {
    expect([
      ...problems(current.inputs, baseline.inputs).stale,
      ...problems(current.classConstants, baseline.classConstants).stale,
    ]).toEqual([]);
  });
});
