#!/usr/bin/env node
import { spawnSync, execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/** Linting a byte of a test takes about a quarter of the time a byte of app code does. */
const TEST_COST = 0.25;

/** @param {string} file @param {number} size */
export const lintCost = (file, size) =>
  /\.test\.[jt]sx?$/.test(file) ? size * TEST_COST : size;

/** Splits sorted paths into `count` contiguous slices of roughly equal total size. */
export function partition(files, count, sizeOf) {
  const sorted = [...files].sort();
  const total = sorted.reduce((sum, f) => sum + sizeOf(f), 0);
  const slices = Array.from({ length: count }, () => []);
  let index = 0;
  let filled = 0;
  for (const file of sorted) {
    while (index < count - 1 && filled >= (total * (index + 1)) / count)
      index++;
    slices[index].push(file);
    filled += sizeOf(file);
  }
  return slices;
}

export function parseShard(arg) {
  const match = /^--shard=(\d+)\/(\d+)$/.exec(arg);
  const [index, count] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  if (count < 1 || index < 1 || index > count) {
    throw new Error(
      `Invalid shard ${arg}: expected --shard=I/N with 1 <= I <= N`
    );
  }
  return { index, count };
}

const ROOT_CONFIG = 'eslint.config.js';

const trackedFiles = () =>
  execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);

/** The files `eslint .` would lint, from a list or all tracked ones: ESLint reports unmatched and ignored files alike as ignored. */
export async function lintableFiles(files = trackedFiles()) {
  const { ESLint } = await import('eslint');
  const eslint = new ESLint({ overrideConfigFile: ROOT_CONFIG });
  const kept = [];
  for (const file of files) {
    if (!(await eslint.isPathIgnored(file))) kept.push(file);
  }
  return kept;
}

async function main() {
  const args = process.argv.slice(2);
  const shard = args[0]?.startsWith('--shard')
    ? parseShard(args.shift())
    : null;
  let targets = ['.'];
  if (args[0] === '--files') {
    targets = await lintableFiles(args.splice(0).slice(1));
    console.log(`Full lint of ${targets.length} changed files`);
    if (targets.length === 0) return;
  }
  if (shard) {
    const files = await lintableFiles();
    targets = partition(files, shard.count, (f) =>
      lintCost(f, statSync(f).size)
    )[shard.index - 1];
    console.log(
      `Shard ${shard.index}/${shard.count}: ${targets.length} of ${files.length} files`
    );
    if (targets.length === 0) return;
  }
  const eslintApi = createRequire(import.meta.url).resolve('eslint');
  const eslintBin = join(dirname(eslintApi), '../bin/eslint.js');
  const heapFlag = /--max-old-space-size/.test(process.env.NODE_OPTIONS ?? '')
    ? []
    : ['--max-old-space-size=6144'];
  const result = spawnSync(
    process.execPath,
    [
      ...heapFlag,
      eslintBin,
      '-c',
      ROOT_CONFIG,
      ...targets,
      '--max-warnings',
      '0',
      '--pass-on-unpruned-suppressions',
      ...args,
    ],
    { stdio: 'inherit' }
  );
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
