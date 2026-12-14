import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';

// Shared runner for shrink-only guards that count matching lines per file under components/ (App.tsx and context/ are out of scope).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

export interface LineCountGuard {
  name: string;
  baseline: string;
  envVar: string;
  /** Repo-relative files or folders left out (the shared component itself, dev pages). */
  skip: string[];
  /** True for each line that counts; `src` is the whole file, `lines` its lines and `index` this line's. */
  matches: (
    line: string,
    src: string,
    index: number,
    lines: string[]
  ) => boolean;
  /** Comment marker that exempts a line, such as "allow-select:". */
  allow: string;
  advice: string;
}

const files = (dir: string, skip: string[]): string[] =>
  readdirSync(dir).flatMap((name) => {
    const abs = join(dir, name);
    const rel = toRel(abs);
    if (skip.some((s) => rel === s || rel.startsWith(`${s}/`))) return [];
    if (statSync(abs).isDirectory()) return files(abs, skip);
    return /\.tsx$/.test(rel) && !/\.(test|spec|dev)\.tsx$/.test(rel)
      ? [abs]
      : [];
  });

export const countLines = (g: LineCountGuard): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const abs of files(join(repoRoot, 'components'), g.skip)) {
    const src = readFileSync(abs, 'utf8');
    const lines = src.split('\n');
    const n = lines.filter(
      (l, i) =>
        g.matches(l, src, i, lines) &&
        !l.includes(g.allow) &&
        !(lines[i - 1] ?? '').includes(g.allow)
    ).length;
    if (n > 0) out[toRel(abs)] = n;
  }
  return out;
};

export const runLineCountGuard = (g: LineCountGuard) =>
  describe(g.name, () => {
    const current = countLines(g);
    const path = join(repoRoot, g.baseline);
    if (process.env[g.envVar] === '1')
      writeFileSync(
        path,
        `${JSON.stringify(current, Object.keys(current).sort(), 2)}\n`
      );
    const baseline = JSON.parse(readFileSync(path, 'utf8')) as Record<
      string,
      number
    >;

    it(`adds none (${g.advice}, or "${g.allow} reason" on the line)`, () => {
      const grown = Object.entries(current)
        .filter(([file, n]) => n > (baseline[file] ?? 0))
        .map(([file, n]) => `${file}: ${n} (baseline ${baseline[file] ?? 0})`);
      expect(grown).toEqual([]);
    });

    it(`has no stale baseline entries (lower or delete them in ${g.baseline}, or rerun with ${g.envVar}=1)`, () => {
      const stale = Object.entries(baseline)
        .filter(([file, n]) => (current[file] ?? 0) < n)
        .map(([file]) => file);
      expect(stale).toEqual([]);
    });
  });
