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

const functionSources = (): string[] =>
  readdirSync(FUNCTIONS_SRC)
    .filter((f) => f.endsWith('.ts') && !/\.test\.ts$/.test(f))
    .map((f) => readFileSync(join(FUNCTIONS_SRC, f), 'utf8'));

describe('notServerCgPath', () => {
  it('names every collection group a function queries by a literal name', () => {
    const listed = new Set(serverGroups());
    const used = new Set<string>();
    for (const src of functionSources()) {
      for (const m of src.matchAll(/collectionGroup\(\s*'([^']+)'\s*\)/g)) {
        used.add(m[1]);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((name) => !listed.has(name)).sort()).toEqual([]);
  });
});
