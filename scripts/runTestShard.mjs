#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { affectedByMergeCommit } from '../.github/scripts/affected-tests.mjs';

const args = process.argv.slice(2);
const affectedOnly = args[0] === '--affected';
const tests = affectedOnly ? affectedByMergeCommit() : null;
console.log(
  tests ? `Running ${tests.length} affected test files` : 'Running every test'
);

const result = spawnSync(
  process.execPath,
  [
    'node_modules/vitest/vitest.mjs',
    'run',
    '--reporter=default',
    '--reporter=json',
    ...(affectedOnly ? args.slice(1) : args),
    ...(tests ?? []),
  ],
  { stdio: 'inherit' }
);
process.exitCode = result.status ?? 1;
