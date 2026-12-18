#!/usr/bin/env node
// Runs only the checks a change needs, against origin/dev-paul. Usage: pnpm check:changed [--plan] [--no-lint] [--base=<ref>]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const PRETTIER = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|md|ya?ml)$/;
const SHARED_TYPES = /^(types\.ts|context\/[^/]+Value\.ts)$/;
const guardTests = () => [
  ...readdirSync('tests')
    .filter((f) => f.endsWith('.static.test.ts'))
    .map((f) => `tests/${f}`),
  'tests/copyGuard.test.ts',
];
// Tests that read package.json or the lockfile, which vitest related can't trace.
const PIN_TESTS = [
  'tests/components/landing/landingIcons.test.tsx',
  'tests/hostingFramingHeaders.test.ts',
  'tests/ci.functionCodebases.test.ts',
];

// Generated lists that fail CI when a widget setting or anchor changes without a regenerate.
const MCP_LIST_TESTS = [
  'tests/mcpTourAnchorList.test.ts',
  'tests/mcpWidgetConfigSchemas.test.ts',
  'tests/mcpWidgetCatalogue.test.ts',
];
const WIDGET_SCHEMA = /^components\/widgets\/[^/]+\/settings\.schema\.ts$/;

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);

/** Files changed since the merge base with `base`, plus uncommitted and untracked ones, split into kept and deleted. */
export function changedFiles(base) {
  const [mergeBase] = git('merge-base', 'HEAD', base);
  const all = [
    ...new Set([
      ...git('diff', '--name-only', mergeBase),
      ...git('ls-files', '--others', '--exclude-standard'),
    ]),
  ].sort();
  return {
    files: all.filter((f) => existsSync(f)),
    deleted: all.filter((f) => !existsSync(f)),
  };
}

/** The commands this set of files needs, in run order. */
export function planChecks(
  files,
  { lint = true, deleted = /** @type {string[]} */ ([]) } = {}
) {
  const pnpm = (...args) => ['pnpm', ...args];
  const steps = [];
  const app = files.filter(
    (f) =>
      CODE.test(f) && !f.startsWith('functions/') && !f.startsWith('extension/')
  );
  const fns = files.filter(
    (f) => f.startsWith('functions/src/') && CODE.test(f)
  );
  const ext = files.filter((f) => f.startsWith('extension/') && CODE.test(f));
  const pretty = files.filter((f) => PRETTIER.test(f));
  const any = (re) => files.some((f) => re.test(f));
  // A deleted or renamed-away code file can break its importers, which only a type-check finds.
  const gone = deleted.filter((f) => CODE.test(f));
  const goneIn = (dir) => gone.some((f) => f.startsWith(dir));
  const goneApp = gone.some(
    (f) => !f.startsWith('functions/') && !f.startsWith('extension/')
  );

  if (pretty.length)
    steps.push({
      name: 'prettier',
      cmd: pnpm('exec', 'prettier', '--check', '--ignore-unknown', ...pretty),
    });
  if (lint && app.length)
    steps.push({
      name: 'eslint (app)',
      cmd: pnpm(
        'exec',
        'eslint',
        '--max-warnings',
        '0',
        '--no-warn-ignored',
        ...app
      ),
      env: { NODE_OPTIONS: '--max-old-space-size=7168' },
    });
  if (lint && fns.length)
    steps.push({
      name: 'eslint (functions)',
      cmd: pnpm(
        '-C',
        'functions',
        'exec',
        'node',
        '../node_modules/eslint/bin/eslint.js',
        '--max-warnings',
        '0',
        ...fns.map((f) => f.slice('functions/'.length))
      ),
    });
  if (lint && ext.length)
    steps.push({
      name: 'eslint (extension)',
      cmd: pnpm(
        '-C',
        'extension',
        'exec',
        'node',
        '../node_modules/eslint/bin/eslint.js',
        '--max-warnings',
        '0',
        ...ext.map((f) => f.slice('extension/'.length))
      ),
    });
  const related = [...app, ...ext];
  if (related.length)
    steps.push({
      name: 'unit tests (related)',
      cmd: pnpm('exec', 'vitest', 'related', '--run', ...related),
    });
  // Some guards scan functions/, extension/ and storage.rules too.
  if (
    app.length ||
    fns.length ||
    ext.length ||
    any(/^(locales\/|storage\.rules$)/)
  )
    steps.push({
      name: 'guard tests',
      cmd: pnpm('exec', 'vitest', 'run', ...guardTests()),
    });
  if (fns.length)
    steps.push({
      name: 'functions tests (related)',
      cmd: pnpm(
        '-C',
        'functions',
        'exec',
        'vitest',
        'related',
        '--run',
        ...fns.map((f) => f.slice('functions/'.length))
      ),
    });
  if (any(/(^|\/)package\.json$|^pnpm-lock\.yaml$/))
    steps.push({
      name: 'pin tests',
      cmd: pnpm('exec', 'vitest', 'run', ...PIN_TESTS),
    });
  if (any(/^firestore\.rules$/))
    steps.push({ name: 'rules size', cmd: pnpm('run', 'check:rules-size') });
  if (any(/^config\/(tourAnchors\.ts|tourSurfaces\/)/))
    steps.push({
      name: 'tour anchors',
      cmd: pnpm('run', 'check:tour-anchors'),
    });
  if (
    any(/^(backlog\/|AGENT_BACKLOG\.md$|PAUL_TODO\.md$)/) ||
    deleted.some((f) => f.startsWith('backlog/'))
  )
    steps.push({ name: 'backlog', cmd: pnpm('run', 'backlog', 'check') });
  if (
    any(
      /^(components\/widgets\/[^/]+\/(settings\.schema)\.tsx?|locales\/|types\.ts|config\/tourAnchors)/
    )
  )
    steps.push({
      name: 'generated MCP lists',
      cmd: pnpm('exec', 'vitest', 'run', ...MCP_LIST_TESTS),
    });
  if (any(SHARED_TYPES) || any(WIDGET_SCHEMA) || goneApp)
    steps.push({ name: 'type-check (app)', cmd: pnpm('run', 'type-check') });
  if (fns.length || goneIn('functions/'))
    steps.push({
      name: 'type-check (functions)',
      cmd: pnpm('-C', 'functions', 'run', 'type-check'),
    });
  if (ext.length || goneIn('extension/'))
    steps.push({
      name: 'type-check (extension)',
      cmd: pnpm('-C', 'extension', 'run', 'type-check'),
    });
  return steps;
}

function main() {
  const argv = process.argv.slice(2);
  const base =
    argv.find((a) => a.startsWith('--base='))?.slice(7) ?? 'origin/dev-paul';
  const { files, deleted } = changedFiles(base);
  const steps = planChecks(files, {
    lint: !argv.includes('--no-lint'),
    deleted,
  });
  console.log(
    `${files.length} changed files since ${base}; ${steps.length} checks.`
  );
  if (argv.includes('--plan')) {
    for (const s of steps)
      console.log(
        `- ${s.name}: ${s.cmd.slice(0, 8).join(' ')}${s.cmd.length > 8 ? ' ...' : ''}`
      );
    return;
  }
  const failed = [];
  for (const s of steps) {
    console.log(`\n== ${s.name}`);
    const r = spawnSync(s.cmd[0], s.cmd.slice(1), {
      stdio: 'inherit',
      env: { ...process.env, ...s.env },
    });
    if (r.status !== 0) failed.push(s.name);
  }
  console.log(
    failed.length ? `\nFailed: ${failed.join(', ')}` : '\nAll checks passed.'
  );
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
