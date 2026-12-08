import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

// Blocks new handrolled small uppercase labels; use components/common/SectionLabel.tsx. Baseline counts only shrink.
// What stays: one-site colours (teal, purple, indigo), per-item colour maps, table captions, and text-xxxs badges.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = join(
  repoRoot,
  'tests/fixtures/sectionLabelGuardBaseline.json'
);
const SKIP = [
  'components/dev',
  'components/playground',
  'components/common/SectionLabel.tsx',
  // Button's own size classes, not labels.
  'components/common/Button.tsx',
];
// Elements whose uppercase text is a control, a tab, a chip or a table heading, not a label.
const NOT_LABEL_TAGS = new Set([
  'button',
  'a',
  'th',
  'summary',
  'option',
  'input',
  'select',
  'textarea',
  'kbd',
]);
const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

export const isLabelLook = (cls: string): boolean =>
  /\buppercase\b/.test(cls) &&
  /\btracking-(wide|wider|widest)\b/.test(cls) &&
  /\bfont-(semibold|bold|black)\b/.test(cls) &&
  !/\b(?:[a-z-]+:)?(bg-|border|rounded|cursor-pointer|px-[2-9]|py-[1-9])/.test(
    cls
  ) &&
  !/\bhover:/.test(cls);

const sourceFiles = (): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (SKIP.some((d) => rel === d || rel.startsWith(`${d}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (/\.tsx$/.test(rel) && !/\.(test|spec)\.tsx$/.test(rel)) {
      out.push(abs);
    }
  };
  visit(join(repoRoot, 'components'));
  return out;
};

const stringsIn = (node: ts.Node): string[] => {
  const out: string[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      out.push(n.text);
    } else if (ts.isTemplateExpression(n)) {
      out.push(n.head.text, ...n.templateSpans.map((s) => s.literal.text));
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
  return out;
};

const hasAllowComment = (sf: ts.SourceFile, node: ts.Node): boolean => {
  const text = sf.text;
  const start = node.getStart(sf);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const prevStart = text.lastIndexOf('\n', lineStart - 2) + 1;
  const lineEnd = text.indexOf('\n', start);
  return /allow-uppercase-label:/.test(
    text.slice(prevStart, lineEnd === -1 ? undefined : lineEnd)
  );
};

export const labelLooksIn = (sf: ts.SourceFile): number => {
  let count = 0;
  const visit = (n: ts.Node) => {
    if (
      ts.isJsxAttribute(n) &&
      n.name.getText(sf) === 'className' &&
      n.initializer
    ) {
      const el = n.parent.parent;
      const tag =
        ts.isJsxOpeningElement(el) || ts.isJsxSelfClosingElement(el)
          ? el.tagName.getText(sf)
          : '';
      if (
        !NOT_LABEL_TAGS.has(tag) &&
        isLabelLook(stringsIn(n.initializer).join(' ')) &&
        !hasAllowComment(sf, n)
      )
        count += 1;
      return;
    }
    if (
      (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) &&
      !ts.isJsxAttribute(n.parent) &&
      isLabelLook(n.text) &&
      !hasAllowComment(sf, n)
    ) {
      count += 1;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return count;
};

const current = (): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const abs of sourceFiles()) {
    const sf = ts.createSourceFile(
      abs,
      readFileSync(abs, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const n = labelLooksIn(sf);
    if (n > 0) out[toRel(abs)] = n;
  }
  return Object.fromEntries(
    Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1))
  );
};

describe('section label guard', () => {
  const counts = current();
  if (process.env.SECTION_LABEL_GUARD_WRITE_BASELINE === '1') {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(counts, null, 2)}\n`);
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Record<
    string,
    number
  >;

  it('recognizes the handrolled label look and skips controls', () => {
    const yes = [
      'block text-xxs font-bold text-slate-500 uppercase tracking-widest mb-1',
      'text-xs font-semibold uppercase tracking-wide text-slate-500',
      'text-white/60 text-xs uppercase tracking-widest font-bold',
    ];
    const no = [
      'rounded-full bg-slate-100 px-2 py-0.5 text-xxs font-bold uppercase tracking-wider',
      'text-xs font-bold uppercase tracking-wider hover:text-slate-900',
      'text-sm font-semibold text-slate-700',
      'border-b-2 px-3 py-2 text-xs font-bold uppercase tracking-wider',
    ];
    for (const c of yes) expect(isLabelLook(c), c).toBe(true);
    for (const c of no) expect(isLabelLook(c), c).toBe(false);
  });

  it('adds no new handrolled section label (use SectionLabel, or add an allow-uppercase-label: reason comment)', () => {
    const grown = Object.entries(counts)
      .filter(([file, n]) => n > (baseline[file] ?? 0))
      .map(([file, n]) => `${file}: ${n} (baseline ${baseline[file] ?? 0})`);
    expect(grown).toEqual([]);
  });

  it('has no stale baseline (lower the counts in tests/fixtures/sectionLabelGuardBaseline.json)', () => {
    const stale = Object.entries(baseline)
      .filter(([file, n]) => (counts[file] ?? 0) < n)
      .map(([file, n]) => `${file}: ${counts[file] ?? 0} (baseline ${n})`);
    expect(stale).toEqual([]);
  });
});
