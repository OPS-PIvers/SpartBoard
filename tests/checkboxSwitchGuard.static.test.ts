import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

// Fails on a new native checkbox or hand-built switch; use Checkbox, Toggle or ToggleRow from components/common.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = join(
  repoRoot,
  'tests/fixtures/checkboxSwitchGuardBaseline.json'
);
const SKIP = [
  'components/common/Checkbox.tsx',
  'components/common/Toggle.tsx',
  'components/dev',
  'components/playground',
];
const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

type Counts = Record<string, number>;
interface Baseline {
  checkbox: Counts;
  switch: Counts;
}

const files = (): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (SKIP.some((s) => rel === s || rel.startsWith(`${s}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (/\.tsx$/.test(rel) && !/\.(test|spec)\.tsx$/.test(rel)) {
      out.push(abs);
    }
  };
  visit(join(repoRoot, 'components'));
  return out;
};

const attrText = (attr: ts.JsxAttribute): string | undefined => {
  const init = attr.initializer;
  if (!init) return undefined;
  if (ts.isStringLiteral(init)) return init.text;
  if (
    ts.isJsxExpression(init) &&
    init.expression &&
    ts.isStringLiteralLike(init.expression)
  )
    return init.expression.text;
  return undefined;
};

const scan = (): Baseline => {
  const found: Baseline = { checkbox: {}, switch: {} };
  for (const abs of files()) {
    const src = readFileSync(abs, 'utf8');
    if (!src.includes('checkbox') && !src.includes('switch')) continue;
    const sf = ts.createSourceFile(
      abs,
      src,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const rel = toRel(abs);
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
        const get = (name: string) =>
          attrs.find((a) => a.name.getText() === name);
        const tag = node.tagName.getText();
        const type = get('type');
        const role = get('role');
        if (tag === 'input' && type && attrText(type) === 'checkbox')
          found.checkbox[rel] = (found.checkbox[rel] ?? 0) + 1;
        if (role && attrText(role) === 'switch')
          found.switch[rel] = (found.switch[rel] ?? 0) + 1;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return found;
};

const sorted = (c: Counts): Counts =>
  Object.fromEntries(Object.entries(c).sort(([a], [b]) => a.localeCompare(b)));

const problems = (
  found: Counts,
  baseline: Counts,
  advice: string
): string[] => {
  const out: string[] = [];
  for (const [file, n] of Object.entries(found)) {
    const allowed = baseline[file] ?? 0;
    if (n > allowed)
      out.push(`${file}: ${n} found, ${allowed} allowed. ${advice}`);
  }
  for (const [file, allowed] of Object.entries(baseline)) {
    if ((found[file] ?? 0) < allowed)
      out.push(
        `${file}: ${found[file] ?? 0} found, baseline says ${allowed}. Lower it in tests/fixtures/checkboxSwitchGuardBaseline.json (run with UPDATE_BASELINE=1).`
      );
  }
  return out;
};

describe('checkbox and switch guard', () => {
  const found = scan();
  if (process.env.UPDATE_BASELINE === '1') {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify({ checkbox: sorted(found.checkbox), switch: sorted(found.switch) }, null, 2)}\n`
    );
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Baseline;

  it('uses the shared Checkbox for every checkbox', () => {
    expect(
      problems(
        found.checkbox,
        baseline.checkbox,
        'Use Checkbox from components/common/Checkbox (label, description, indeterminate, size, align and anchor are built in).'
      )
    ).toEqual([]);
  });

  it('uses Toggle or ToggleRow for every switch', () => {
    expect(
      problems(
        found.switch,
        baseline.switch,
        'Use Toggle or ToggleRow from components/common instead of a hand-built role="switch".'
      )
    ).toEqual([]);
  });
});
