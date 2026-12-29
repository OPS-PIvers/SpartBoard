#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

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
        '--max-warnings',
        '0',
        '--no-warn-ignored',
        ...spread,
        ...targets,
      ],
    },
  ];
}

const run = ({ name, args }) =>
  new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(process.execPath, args);
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => (output += error.message));
    child.on('close', (code) => {
      const seconds = ((Date.now() - start) / 1000).toFixed(1);
      console.log(`== ${name}: ${code === 0 ? 'ok' : 'FAILED'} in ${seconds}s`);
      if (code !== 0) console.log(output);
      resolve(code === 0);
    });
  });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = await Promise.all(
    lintCommands(process.argv.slice(2)).map(run)
  );
  if (results.includes(false)) process.exitCode = 1;
}
