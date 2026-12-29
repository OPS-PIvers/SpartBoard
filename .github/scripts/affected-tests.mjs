#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDoc, resolveSpec, SHARED, specifiers } from './needs-job.mjs';

const CODE = /\.(ts|tsx|mts|js|mjs|jsx)$/;
const TEST = /\.(test|spec)\.(ts|tsx|js|jsx|mjs)$/;
const NOT_ROOT_SUITE =
  /^(functions|remotion|tests\/(e2e|e2e-emulator|rules|perf|importCorpus))\//;
const RUN_ALL = [...SHARED, /^vite[^/]*\.config\.ts$/, /^vitest[^/]*\.ts$/];
const SETUP = [
  'tests/setTz.ts',
  'tests/setup.ts',
  'tests/setup-dom.ts',
  'tests/setup-axe.ts',
  'vitest.config.ts',
  'scripts/runTestShard.mjs',
];
const READS_THE_REPO =
  /\b(readFileSync|readFile|readdirSync|readdir|globSync|existsSync|statSync|execFileSync|execSync|spawnSync)\s*\(|import\.meta\.glob/;
const TOOLING = /^(tests|scripts|eslint-rules|\.github)\//;
const isTestCode = (path) => TEST.test(path) || TOOLING.test(path);
const FILES_PER_SHARD = 280;
export const MAX_SHARDS = 6;

/** Import paths that load code when the file runs, including the ones tests hand to vi.mock. */
export function runtimeSpecifiers(source) {
  const loaded = source
    .replace(/\bimport\s+type\s[^'";]*?\sfrom\s*['"][^'"]+['"]/g, '')
    .replace(/\bexport\s+type\s[^'";]*?\sfrom\s*['"][^'"]+['"]/g, '');
  const mocked = [
    ...loaded.matchAll(
      /\bvi\s*\.\s*(?:mock|doMock|unmock|importActual|importMock)\s*(?:<[^(]*>)?\(\s*['"]([^'"]+)['"]/g
    ),
  ].map((match) => match[1]);
  return [...specifiers(loaded), ...mocked];
}

/** @param {string} repoRoot @returns {(path: string) => { source: string, deps: string[], unsure: boolean }} */
function moduleReader(repoRoot) {
  const seen = new Map();
  return (path) => {
    const known = seen.get(path);
    if (known) return known;
    const file = join(repoRoot, path);
    const source = CODE.test(path) ? readFileSync(file, 'utf-8') : '';
    const deps = [];
    let unsure = false;
    for (const spec of runtimeSpecifiers(source)) {
      try {
        const target = resolveSpec(repoRoot, file, spec);
        if (target) deps.push(relative(repoRoot, target).split('\\').join('/'));
      } catch (error) {
        // Test files hold sample code whose imports lead nowhere; app code never should.
        if (!isTestCode(path)) throw error;
        unsure = true;
      }
    }
    const entry = { source, deps: [...new Set(deps)], unsure };
    seen.set(path, entry);
    return entry;
  };
}

function closure(starts, read) {
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    for (const dep of read(queue.pop()).deps) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      queue.push(dep);
    }
  }
  return seen;
}

/**
 * Root-suite tests a change can affect, or null for all of them.
 * @param {string[]} changed
 * @param {string} repoRoot
 * @param {string[]} tracked every tracked file
 * @returns {string[] | null}
 */
export function affectedTests(changed, repoRoot, tracked) {
  const code = changed.filter((path) => !isDoc(path));
  if (code.some((path) => RUN_ALL.some((re) => re.test(path)))) return null;
  const read = moduleReader(repoRoot);
  const setup = closure(
    SETUP.filter((path) => existsSync(join(repoRoot, path))),
    read
  );
  if (code.some((path) => setup.has(path))) return null;

  const tests = tracked.filter(
    (path) => TEST.test(path) && !NOT_ROOT_SUITE.test(path)
  );
  const importers = new Map();
  for (const path of closure(tests, read))
    for (const dep of read(path).deps)
      importers.set(dep, [...(importers.get(dep) ?? []), path]);

  const reached = new Set();
  const queue = [...code];
  for (const path of closure(tests, read)) {
    const { source, unsure } = read(path);
    if (isTestCode(path) && (unsure || READS_THE_REPO.test(source)))
      queue.push(path);
  }
  while (queue.length) {
    const path = queue.pop();
    if (reached.has(path)) continue;
    reached.add(path);
    queue.push(...(importers.get(path) ?? []));
  }
  const picked = tests.filter((path) => reached.has(path));
  return picked.length > 0 ? picked : null;
}

/**
 * Root-suite tests that import a changed file, nearest first, or null when the change reaches every test's setup.
 * Unlike affectedTests it leaves out tests that read the repo as text; checkChanged.mjs runs those guards by name.
 * @param {string[]} changed
 * @param {string} repoRoot
 * @param {string[]} tracked
 * @returns {{ path: string, distance: number }[] | null}
 */
export function importingTests(changed, repoRoot, tracked) {
  if (changed.some((path) => RUN_ALL.some((re) => re.test(path)))) return null;
  const read = moduleReader(repoRoot);
  const setup = closure(
    SETUP.filter((path) => existsSync(join(repoRoot, path))),
    read
  );
  if (changed.some((path) => setup.has(path))) return null;
  const tests = tracked.filter(
    (path) => TEST.test(path) && !NOT_ROOT_SUITE.test(path)
  );
  const importers = new Map();
  for (const path of closure(tests, read))
    for (const dep of read(path).deps)
      importers.set(dep, [...(importers.get(dep) ?? []), path]);
  const distance = new Map(changed.map((path) => [path, 0]));
  const queue = [...changed];
  for (let i = 0; i < queue.length; i++) {
    for (const path of importers.get(queue[i]) ?? []) {
      if (distance.has(path)) continue;
      distance.set(path, distance.get(queue[i]) + 1);
      queue.push(path);
    }
  }
  return tests
    .filter((path) => distance.has(path))
    .map((path) => ({ path, distance: distance.get(path) }))
    .sort((a, b) => a.distance - b.distance);
}

/** @param {string[] | null} tests */
export function shardCount(tests) {
  if (!tests) return MAX_SHARDS;
  return Math.min(
    MAX_SHARDS,
    Math.max(1, Math.ceil(tests.length / FILES_PER_SHARD))
  );
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf-8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter(Boolean);

/** Tests affected by the checked-out PR merge commit; anything uncertain runs them all. */
export function affectedByMergeCommit() {
  try {
    const changed = git(
      'diff',
      '--name-only',
      '--no-renames',
      'HEAD^1',
      'HEAD'
    );
    if (changed.length === 0) return null;
    return affectedTests(changed, process.cwd(), git('ls-files'));
  } catch (error) {
    process.stderr.write(
      `::warning::Running every unit test: ${error instanceof Error ? error.message : error}\n`
    );
    return null;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tests = affectedByMergeCommit();
  const count = shardCount(tests);
  process.stderr.write(
    `Unit tests: ${tests ? `${tests.length} affected files` : 'all'} on ${count} runner(s)\n`
  );
  const shards = Array.from({ length: count }, (_, i) => i + 1);
  process.stdout.write(
    `unit_tests=${tests ? 'affected' : 'all'}\nunit_shards=${JSON.stringify(shards)}\nunit_shard_count=${count}\n`
  );
}
