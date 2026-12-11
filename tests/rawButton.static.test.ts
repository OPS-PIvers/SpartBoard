import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

// Fails on a new raw <button> that copies a Button or AiActionButton look (shared-components slice 7).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = join(repoRoot, 'tests/fixtures/rawButtonBaseline.json');
const SKIP_DIRS = ['components/dev', 'components/legal'];
// The shared buttons and the controls that own their own pressed look.
const ALLOWED = new Set([
  'components/common/Button.tsx',
  'components/common/IconButton.tsx',
  'components/common/AiActionButton.tsx',
  'components/common/SplitButton.tsx',
  'components/common/SegmentedControl.tsx',
  'components/common/Toggle.tsx',
  'components/common/ChipSelect.tsx',
]);

const USE: Record<string, string> = {
  primary: 'Button (variant "primary")',
  secondary: 'Button (variant "secondary")',
  outline: 'Button (variant "outline")',
  quiet: 'Button (variant "quiet")',
  solid: 'Button (variant "danger-solid" or "success")',
  ai: 'AiActionButton (Wand2, outline or solid)',
  icon: 'IconButton (variant ghost, muted, danger-hover or on-dark; size xs to xl)',
};

const BG = (c: string) => new RegExp(String.raw`(?<![:\w-])bg-(?:${c})\b`);
const LOOKS: [string, (cls: string, iconOnly: boolean) => boolean][] = [
  [
    'primary',
    (c) => BG('brand-blue-primary').test(c) && /\btext-white\b/.test(c),
  ],
  [
    'solid',
    (c) =>
      BG(
        'red-600|red-700|emerald-600|emerald-700|brand-red-primary|brand-red'
      ).test(c) && /\btext-white\b/.test(c),
  ],
  [
    'outline',
    (c) =>
      BG('white').test(c) &&
      /\bborder-slate-\d/.test(c) &&
      /\bpx-/.test(c) &&
      /\brounded/.test(c),
  ],
  [
    'secondary',
    (c) =>
      BG('slate-100|slate-200').test(c) &&
      /\bhover:bg-slate-/.test(c) &&
      /\bpx-/.test(c),
  ],
  [
    'quiet',
    (c) =>
      !/(?<![:\w-])bg-/.test(c) &&
      /\btext-slate-[567]00\b/.test(c) &&
      /\bhover:bg-slate-[12]00\b/.test(c) &&
      /\bpx-[2-9]/.test(c) &&
      /\btext-(xs|sm)\b/.test(c),
  ],
  [
    'icon',
    (c, iconOnly) =>
      iconOnly &&
      !/(?<![:\w-])bg-/.test(c) &&
      /\bp-(1|1\.5|2)\b/.test(c) &&
      /\brounded(-(sm|md|lg|full))?\b/.test(c) &&
      /\btext-(slate-[3-6]00|white)\b/.test(c),
  ],
];

// Selectable rows, tabs, toggles and tiles are not buttons in this sense.
const NOT_A_BUTTON =
  /\b(w-full\s[^"]*text-left|text-left\s[^"]*w-full|aspect-)/;
const TOGGLE_ATTRS = new Set([
  'role',
  'aria-pressed',
  'aria-selected',
  'aria-checked',
]);

const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

const sourceFiles = (): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (SKIP_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (/\.tsx$/.test(rel) && !/\.(test|spec|dev)\.tsx$/.test(rel)) {
      out.push(abs);
    }
  };
  visit(join(repoRoot, 'components'));
  return out;
};

// Static class text of an expression; null when a conditional picks the look.
const classText = (
  node: ts.Node,
  consts: Map<string, ts.Expression>,
  depth = 0
): string | null => {
  if (depth > 4) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  if (ts.isJsxExpression(node))
    return node.expression ? classText(node.expression, consts, depth) : null;
  if (ts.isParenthesizedExpression(node))
    return classText(node.expression, consts, depth);
  if (ts.isConditionalExpression(node)) return null;
  if (ts.isIdentifier(node)) {
    const init = consts.get(node.text);
    return init ? classText(init, consts, depth + 1) : '';
  }
  if (ts.isTemplateExpression(node)) {
    let out = node.head.text;
    for (const span of node.templateSpans) {
      const inner = classText(span.expression, consts, depth + 1);
      if (inner === null) return null;
      out += ` ${inner} ${span.literal.text}`;
    }
    return out;
  }
  if (ts.isBinaryExpression(node)) {
    const l = classText(node.left, consts, depth + 1);
    const r = classText(node.right, consts, depth + 1);
    return l === null || r === null ? null : `${l} ${r}`;
  }
  return '';
};

const isAiButton = (el: ts.JsxElement): boolean => {
  let ai = false;
  const walk = (n: ts.Node) => {
    if (ts.isJsxText(n) && /\bwith AI\b/.test(n.text)) ai = true;
    if (
      (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) &&
      n.tagName.getText() === 'Wand2'
    )
      ai = true;
    n.forEachChild(walk);
  };
  el.children.forEach(walk);
  return ai;
};

const scanFile = (abs: string): Record<string, number> => {
  const src = ts.createSourceFile(
    abs,
    readFileSync(abs, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const consts = new Map<string, ts.Expression>();
  const counts: Record<string, number> = {};
  const lucide = new Set<string>();
  const collect = (n: ts.Node) => {
    if (
      ts.isImportDeclaration(n) &&
      ts.isStringLiteral(n.moduleSpecifier) &&
      n.moduleSpecifier.text === 'lucide-react'
    ) {
      const bindings = n.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        for (const e of bindings.elements) lucide.add(e.name.text);
    }
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer)
      consts.set(n.name.text, n.initializer);
    n.forEachChild(collect);
  };
  collect(src);
  const visit = (n: ts.Node) => {
    const opening = ts.isJsxElement(n)
      ? n.openingElement
      : ts.isJsxSelfClosingElement(n)
        ? n
        : null;
    if (opening && opening.tagName.getText() === 'button') {
      let cls: string | null = '';
      let toggle = false;
      for (const attr of opening.attributes.properties) {
        if (!ts.isJsxAttribute(attr)) continue;
        const name = attr.name.getText();
        if (TOGGLE_ATTRS.has(name)) toggle = true;
        if (name === 'className' && attr.initializer)
          cls = classText(attr.initializer, consts);
      }
      let look: string | undefined;
      if (ts.isJsxElement(n) && isAiButton(n)) look = 'ai';
      else if (!toggle && cls !== null && !NOT_A_BUTTON.test(cls)) {
        const kids = ts.isJsxElement(n)
          ? n.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()))
          : [];
        const iconOnly =
          kids.length === 1 &&
          ts.isJsxSelfClosingElement(kids[0]) &&
          lucide.has(kids[0].tagName.getText());
        look = LOOKS.find(([, test]) => test(cls, iconOnly))?.[0];
      }
      if (look) counts[look] = (counts[look] ?? 0) + 1;
    }
    n.forEachChild(visit);
  };
  visit(src);
  return counts;
};

const currentCounts = (): Record<string, Record<string, number>> => {
  const out: Record<string, Record<string, number>> = {};
  for (const abs of sourceFiles()) {
    const rel = toRel(abs);
    if (ALLOWED.has(rel)) continue;
    const counts = scanFile(abs);
    if (Object.keys(counts).length) out[rel] = counts;
  }
  return Object.fromEntries(
    Object.entries(out).sort(([a], [b]) => a.localeCompare(b))
  );
};

describe('raw button guard', () => {
  it('builds button looks with Button, IconButton or AiActionButton', () => {
    const current = currentCounts();
    if (process.env.RAW_BUTTON_WRITE_BASELINE === '1') {
      writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
    }
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Record<
      string,
      Record<string, number>
    >;
    const grown: string[] = [];
    const shrunk: string[] = [];
    for (const [file, counts] of Object.entries(current)) {
      for (const [look, n] of Object.entries(counts)) {
        const was = baseline[file]?.[look] ?? 0;
        if (n > was)
          grown.push(`${file}: ${n - was} new ${look}. Use ${USE[look]}.`);
      }
    }
    for (const [file, counts] of Object.entries(baseline)) {
      for (const [look, was] of Object.entries(counts)) {
        if ((current[file]?.[look] ?? 0) < was) shrunk.push(`${file} ${look}`);
      }
    }
    expect(
      grown,
      'A raw <button> copies a shared button look. Use the shared component from components/common.'
    ).toEqual([]);
    expect(
      shrunk,
      'Lower tests/fixtures/rawButtonBaseline.json for these (run with RAW_BUTTON_WRITE_BASELINE=1). This list only shrinks.'
    ).toEqual([]);
    // Scans every component file; a busy CI shard runs past the 5s default.
  }, 60_000);

  it('catches each look', () => {
    const look = (cls: string, iconOnly = false) =>
      LOOKS.find(([, t]) => t(cls, iconOnly))?.[0];
    expect(
      look(
        'rounded-lg bg-brand-blue-primary px-4 py-2 text-sm text-white hover:bg-brand-blue-dark'
      )
    ).toBe('primary');
    expect(
      look('rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm')
    ).toBe('outline');
    expect(
      look('px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100')
    ).toBe('quiet');
    expect(look('bg-red-600 hover:bg-red-700 text-white px-4')).toBe('solid');
    expect(
      look('bg-slate-100 hover:bg-slate-200 text-slate-600 px-3 text-xs')
    ).toBe('secondary');
    expect(look('p-1.5 text-slate-400 hover:text-red-500')).toBeUndefined();
    expect(
      look('p-1.5 rounded-lg text-slate-400 hover:bg-slate-100', true)
    ).toBe('icon');
    expect(look('p-1 rounded-sm text-white/80', true)).toBe('icon');
    expect(look('p-1.5 rounded-lg text-slate-400', false)).toBeUndefined();
    expect(
      look('p-2 rounded-lg bg-slate-100 text-slate-600', true)
    ).toBeUndefined();
    expect(
      look('hover:bg-brand-blue-primary hover:text-white')
    ).toBeUndefined();
  });
});
