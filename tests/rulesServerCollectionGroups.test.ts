import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FUNCTIONS_SRC = join(ROOT, 'functions', 'src');

const serverGroups = (): string[] => {
  const rules = readFileSync(join(ROOT, 'firestore.rules'), 'utf8');
  const fn = /function notServerCgPath\(p\)[^\n]*?\(\.\*\/\)\?\(([^)]*)\)/.exec(
    rules
  );
  if (!fn) throw new Error('notServerCgPath not found in firestore.rules');
  return fn[1].split('|');
};

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')
        ? [join(dir, e.name)]
        : []
  );

const functionSources = (): string[] =>
  walk(FUNCTIONS_SRC).map((f) => readFileSync(f, 'utf8'));

// Groups queried through a helper's argument, which no literal scan sees.
const VIA_HELPERS = [
  'claude_activity',
  'mcp_grants',
  'assignments',
  'video_activities',
];

describe('notServerCgPath', () => {
  it('names every collection group a function queries by a literal or a file-level string constant', () => {
    const listed = new Set(serverGroups());
    const used = new Set<string>();
    for (const src of functionSources()) {
      const consts = new Map<string, string>();
      for (const m of src.matchAll(/const (\w+) = '([^']+)'/g)) {
        consts.set(m[1], m[2]);
      }
      for (const m of src.matchAll(
        /collectionGroup\(\s*(?:'([^']+)'|(\w+))\s*\)/g
      )) {
        const name = m[1] ?? consts.get(m[2]);
        if (name) used.add(name);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((name) => !listed.has(name)).sort()).toEqual([]);
  });

  it('names the groups queried through helper arguments', () => {
    const listed = new Set(serverGroups());
    expect(VIA_HELPERS.filter((name) => !listed.has(name))).toEqual([]);
  });
});
