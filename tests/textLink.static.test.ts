import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

// Blocks new bare text buttons: use TextLinkButton (or AddLink / ToolToggleLink). The baseline only shrinks.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = join(repoRoot, 'tests/fixtures/textLinkBaseline.json');
const SKIP_DIRS = ['components/dev', 'components/playground'];
const ALLOWED = ['components/common/TextLinkButton.tsx'];
const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

const sourceFiles = (): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (SKIP_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (
      rel.endsWith('.tsx') &&
      !/\.(test|spec)\.tsx$/.test(rel) &&
      !ALLOWED.includes(rel)
    ) {
      out.push(abs);
    }
  };
  visit(join(repoRoot, 'components'));
  return out;
};

// All string text inside a className value, whether a literal, a template or a conditional.
const classText = (node: ts.Node): string => {
  const parts: string[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isStringLiteralLike(n)) parts.push(n.text);
    else if (
      ts.isTemplateHead(n) ||
      ts.isTemplateMiddle(n) ||
      ts.isTemplateTail(n)
    )
      parts.push(n.text);
    ts.forEachChild(n, walk);
  };
  walk(node);
  return parts.join(' ');
};

/** A bare text button has no fill, border, radius, padding or box size, and small bold coloured text. */
export const isBareTextLink = (cls: string): boolean => {
  const base = cls.split(/\s+/).filter((t) => t && !t.includes(':'));
  const has = (re: RegExp) => base.some((t) => re.test(t));
  return (
    !has(
      /^(bg-|border|rounded|p[xytblr]?-|w-|h-|size-|flex-1$|absolute$|fixed$)/
    ) &&
    has(/^text-(xxs|xs|sm)$/) &&
    has(/^font-(bold|semibold|medium)$/) &&
    has(/^text-(slate|brand-blue|blue|red)-/)
  );
};

const handrolled = (): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const abs of sourceFiles()) {
    const sf = ts.createSourceFile(
      abs,
      readFileSync(abs, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const visit = (n: ts.Node) => {
      if (
        (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) &&
        n.tagName.getText(sf) === 'button'
      ) {
        for (const attr of n.attributes.properties) {
          if (
            ts.isJsxAttribute(attr) &&
            attr.name.getText(sf) === 'className' &&
            attr.initializer &&
            isBareTextLink(classText(attr.initializer))
          ) {
            const rel = toRel(abs);
            counts[rel] = (counts[rel] ?? 0) + 1;
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return counts;
};

describe('text link guard', () => {
  const current = handrolled();
  if (process.env.TEXT_LINK_WRITE_BASELINE === '1') {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(Object.fromEntries(Object.entries(current).sort()), null, 2)}\n`
    );
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Record<
    string,
    number
  >;

  it('recognises a bare text button and nothing else', () => {
    expect(
      isBareTextLink('text-xxs text-slate-400 hover:text-red-500 font-bold')
    ).toBe(true);
    expect(
      isBareTextLink(
        'flex items-center gap-1 text-sm font-semibold text-brand-blue-primary hover:underline'
      )
    ).toBe(true);
    expect(
      isBareTextLink(
        'px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-600 hover:bg-slate-200'
      )
    ).toBe(false);
    expect(isBareTextLink('p-1 text-slate-400 hover:text-red-500')).toBe(false);
  });

  it('adds no new bare text button (use TextLinkButton, AddLink or ToolToggleLink)', () => {
    const added = Object.entries(current)
      .filter(([file, n]) => n > (baseline[file] ?? 0))
      .map(([file, n]) => `${file}: ${n} (baseline ${baseline[file] ?? 0})`);
    expect(added).toEqual([]);
  });

  it('has no stale baseline (lower the counts in tests/fixtures/textLinkBaseline.json)', () => {
    const stale = Object.entries(baseline)
      .filter(([file, n]) => (current[file] ?? 0) < n)
      .map(([file, n]) => `${file}: ${current[file] ?? 0} (baseline ${n})`);
    expect(stale).toEqual([]);
  });

  it('keeps link class strings inside TextLinkButton', () => {
    const offenders = sourceFiles().filter((abs) =>
      /export const \w*LINK_CLASS\b/.test(readFileSync(abs, 'utf8'))
    );
    const aiStyles = readFileSync(
      join(repoRoot, 'components/common/aiPanelStyles.ts'),
      'utf8'
    );
    expect(offenders.map(toRel)).toEqual([]);
    expect(aiStyles).not.toMatch(/LINK_CLASS/);
  });
});
