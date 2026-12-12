import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// generateAi gates and bills the district only when a caller is set, so every callable that can reach it must set one.
const SRC = __dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.ts$/.test(e.name) && !/\.(test|gen)\.ts$/.test(e.name) ? [p] : [];
  });
}

function aiReachingFiles(): Map<string, string> {
  const files = sourceFiles(SRC);
  const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
  const imports = new Map<string, string[]>();
  for (const [f, s] of text) {
    const targets: string[] = [];
    for (const m of s.matchAll(/(?:from\s+|import\(\s*)'(\.[^']+)'/g)) {
      const base = path.resolve(path.dirname(f), m[1]);
      const hit = [`${base}.ts`, path.join(base, 'index.ts')].find((c) =>
        text.has(c)
      );
      if (hit) targets.push(hit);
    }
    imports.set(f, targets);
  }
  // index.ts only re-exports every function; counting it would pull in the whole codebase.
  const entry = path.join(SRC, 'index.ts');
  const reach = new Set([path.join(SRC, 'aiRouter.ts')]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of files) {
      if (reach.has(f) || f === entry) continue;
      if ((imports.get(f) ?? []).some((i) => reach.has(i))) {
        reach.add(f);
        grew = true;
      }
    }
  }
  return new Map([...reach].map((f) => [f, text.get(f) ?? '']));
}

function unwrappedCallables(): string[] {
  const bad: string[] = [];
  for (const [file, s] of aiReachingFiles()) {
    const blocks = s.split(/(?=^export const \w+\s*=\s*onCall\b)/m).slice(1);
    for (const block of blocks) {
      const name = /^export const (\w+)/.exec(block)?.[1] ?? '?';
      // The handler, the call's last argument, must itself be the wrapper.
      const head = block.split(/\nexport /)[0].replace(/\/\/.*$/gm, '');
      if (!/,\s*withDistrictCaller\(\s*async\b/.test(head))
        bad.push(`${path.relative(SRC, file)}: ${name}`);
    }
  }
  return bad.sort();
}

describe('district caller guard', () => {
  it('wraps every callable that can reach generateAi in withDistrictCaller', () => {
    expect(unwrappedCallables()).toEqual([]);
  });

  it('finds the callables it guards', () => {
    const files = [...aiReachingFiles().keys()].map((f) =>
      path.relative(SRC, f)
    );
    expect(files).toEqual(
      expect.arrayContaining(['aiGeneration.ts', 'quizTranslation.ts'])
    );
  });
});
