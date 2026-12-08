import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';

// Blocks new handrolled status chips: use StatusBadge (components/common/StatusBadge.tsx). The baseline may only shrink.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = join(repoRoot, 'tests/fixtures/statusBadgeBaseline.json');
const SKIP = ['components/dev', 'components/playground', 'components/legal'];
const ALLOWED_FILES = new Set(['components/common/StatusBadge.tsx']);
const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

const looksLikeChip = (s: string): boolean =>
  /\brounded(-full|-sm|-md)?\b/.test(s) &&
  /\bbg-(slate|amber|emerald|red|rose|indigo|blue|green|orange)-(50|100|200)\b/.test(
    s
  ) &&
  /\bpx-(1|1\.5|2|2\.5)\b/.test(s) &&
  /\bpy-(0\.5|px|1)\b/.test(s) &&
  /\btext-(xxs\b|xs\b|\[1[01]px\])/.test(s) &&
  !/\b(hover:|cursor-pointer|focus|font-mono|border-|w-\d|h-\d)/.test(s);

const files = (): string[] => {
  const out: string[] = [];
  const visit = (abs: string) => {
    const rel = toRel(abs);
    if (SKIP.some((d) => rel === d || rel.startsWith(`${d}/`))) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) visit(join(abs, name));
    } else if (/\.tsx$/.test(rel) && !/\.(test|spec)\.tsx$/.test(rel)) {
      if (!ALLOWED_FILES.has(rel)) out.push(abs);
    }
  };
  visit(join(repoRoot, 'components'));
  return out;
};

const countChips = (abs: string): number => {
  const text = readFileSync(abs, 'utf8');
  const sf = ts.createSourceFile(
    abs,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const lines = text.split('\n');
  let n = 0;
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
      const near = `${lines[line - 1] ?? ''}${lines[line] ?? ''}`;
      if (looksLikeChip(node.text) && !/allow-chip:/.test(near)) n += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
};

describe('status chips use StatusBadge', () => {
  it('has no new handrolled chip class strings', () => {
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Record<
      string,
      number
    >;
    const now: Record<string, number> = {};
    for (const abs of files()) {
      const n = countChips(abs);
      if (n > 0) now[toRel(abs)] = n;
    }
    if (process.env.UPDATE_STATUS_BADGE_BASELINE === '1') {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(Object.fromEntries(Object.entries(now).sort()), null, 2)}\n`
      );
      return;
    }
    const grown = Object.entries(now)
      .filter(([f, n]) => n > (baseline[f] ?? 0))
      .map(([f, n]) => `${f}: ${n} (baseline ${baseline[f] ?? 0})`);
    expect(
      grown,
      'Use <StatusBadge> from components/common/StatusBadge.tsx instead of a new tinted rounded span. A selection or filter pill is a SegmentedControl or ChipSelect. Add `allow-chip: reason` on the line for a real exception.'
    ).toEqual([]);
    const shrunk = Object.entries(baseline)
      .filter(([f, n]) => (now[f] ?? 0) < n)
      .map(([f]) => f);
    expect(
      shrunk,
      'Chips were migrated. Lower the baseline: UPDATE_STATUS_BADGE_BASELINE=1 pnpm exec vitest --run tests/statusBadge.static.test.ts'
    ).toEqual([]);
    // Scans every component file; a busy CI shard runs past the 5s default.
  }, 60_000);
});
