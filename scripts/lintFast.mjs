#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { FULL_LINT_JUDGES_DISABLES } from './lintRules.mjs';

const require = createRequire(import.meta.url);
const packageBin = (name, bin) =>
  join(dirname(require.resolve(`${name}/package.json`)), bin);
const FILES_WORTH_WORKERS = 60;

/** The two halves of the fast app lint: type and React Compiler rules in oxlint, everything else in ESLint. */
export function lintCommands(files, cores = availableParallelism()) {
  const targets = files.length ? files : ['.'];
  const workers = Math.min(4, cores - 1);
  const spread =
    workers > 1 && (!files.length || files.length >= FILES_WORTH_WORKERS)
      ? ['--concurrency', String(workers)]
      : [];
  return [
    {
      name: 'oxlint (types, React Compiler)',
      args: [
        packageBin('oxlint', 'bin/oxlint'),
        '--deny-warnings',
        '--report-unused-disable-directives-severity=warn',
        '--format=json',
        '--no-error-on-unmatched-pattern',
        ...targets,
      ],
    },
    {
      name: 'eslint (everything else)',
      args: [
        packageBin('eslint', 'bin/eslint.js'),
        '-c',
        'eslint.fast.config.js',
        '--report-unused-disable-directives-severity=warn',
        '--format=json',
        '--no-warn-ignored',
        '--pass-on-unpruned-suppressions',
        ...spread,
        ...targets,
      ],
    },
  ];
}

const UNUSED = /^Unused eslint-disable directive/;
const slashes = (path) => path.split('\\').join('/');

/** @typedef {{ file: string, line: number, rule: string, text: string }} Problem */

/** @returns {Problem[]} */
export const oxlintProblems = (json) =>
  JSON.parse(json).diagnostics.map((d) => ({
    file: slashes(d.filename),
    line: d.labels?.[0]?.span?.line ?? 0,
    rule: d.code ?? '',
    text: d.message,
  }));

/** @returns {Problem[]} */
export const eslintProblems = (json, root = process.cwd()) =>
  JSON.parse(json).flatMap((file) =>
    file.messages.map((m) => ({
      file: slashes(relative(root, file.filePath)),
      line: m.line ?? 0,
      rule: m.ruleId ?? '',
      text: m.message,
    }))
  );

/**
 * What to report. Each linter calls the other's disable comments unused, so one is stale only when both say so.
 * @param {Problem[]} oxlint
 * @param {Problem[]} eslint
 */
export function combine(oxlint, eslint, undecided = FULL_LINT_JUDGES_DISABLES) {
  const at = (p) => `${p.file}:${p.line}`;
  const unusedInOxlint = new Set(
    oxlint.filter((p) => UNUSED.test(p.text)).map(at)
  );
  return [
    ...oxlint.filter((p) => !UNUSED.test(p.text)),
    ...eslint.filter(
      (p) =>
        !UNUSED.test(p.text) ||
        (unusedInOxlint.has(at(p)) && !undecided.includes(p.file))
    ),
  ];
}

const run = ({ name, args }) =>
  new Promise((resolve, reject) => {
    const start = Date.now();
    const child = spawn(process.execPath, args);
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      console.log(`${name}: ${((Date.now() - start) / 1000).toFixed(1)}s`);
      const output = Buffer.concat(stdout).toString();
      if (code === 0 || code === 1) resolve({ code, output });
      else
        reject(
          new Error(
            `${name} crashed (exit ${code})\n${output}${Buffer.concat(stderr).toString()}`
          )
        );
    });
  });

async function main() {
  const [oxlint, eslint] = await Promise.all(
    lintCommands(process.argv.slice(2)).map(run)
  );
  const fromOxlint = oxlintProblems(oxlint.output);
  const problems = combine(fromOxlint, eslintProblems(eslint.output));
  for (const { file, line, rule, text } of problems)
    console.log(`${file}:${line}  ${rule}  ${text}`);
  console.log(
    problems.length ? `${problems.length} lint problems.` : 'Lint passed.'
  );
  if (problems.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
