#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { availableParallelism, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  importingTests,
  isRootTest,
} from '../.github/scripts/affected-tests.mjs';
import { extensionImports } from '../.github/scripts/needs-job.mjs';

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const PRETTIER = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|md|ya?ml)$/;
const SHARED_TYPES = /^(types\.ts|context\/[^/]+Value\.ts)$/;
const guardTests = () => [
  ...readdirSync('tests')
    .filter((f) => f.endsWith('.static.test.ts'))
    .map((f) => `tests/${f}`),
  'tests/copyGuard.test.ts',
  'tests/fieldGuard.test.ts',
  'tests/quizFileSize.test.ts',
  'tests/sectionLabelGuard.test.ts',
  'tests/tourAnchors.test.ts',
];
const FUNCTIONS_GUARD_TESTS = [
  'src/districtCallerGuard.test.ts',
  'src/safeLog.test.ts',
  'src/viewAsCallableCoverage.test.ts',
];
const WIDGET_SCHEMA = /^components\/widgets\/[^/]+\/settings\.schema\.ts$/;
const PIN_TESTS = [
  'tests/components/landing/landingIcons.test.tsx',
  'tests/hostingFramingHeaders.test.ts',
  'tests/ci.functionCodebases.test.ts',
];

export const GENERATORS = [
  ['tests/courseSharedCopy.test.ts', 'UPDATE_COURSE_SHARED_COPY'],
  ['tests/focusSharedCopy.test.ts', 'UPDATE_FOCUS_SHARED_COPY'],
  ['tests/importSharedCopy.test.ts', 'UPDATE_IMPORT_SHARED_COPY'],
  ['tests/liveTourGuideSync.test.ts', 'UPDATE_TOUR_ANCHOR_LIST'],
  ['tests/mcpBoardBackgroundsCopy.test.ts', 'UPDATE_BOARD_BACKGROUNDS_COPY'],
  ['tests/mcpBoardEngineCopy.test.ts', 'UPDATE_BOARD_ENGINE_COPY'],
  ['tests/mcpSeatingLayoutsCopy.test.ts', 'UPDATE_SEATING_LAYOUTS_COPY'],
  ['tests/mcpSketchChangesCopy.test.ts', 'UPDATE_SKETCH_CHANGES_COPY'],
  ['tests/mcpTourAnchorList.test.ts', 'UPDATE_TOUR_ANCHOR_LIST'],
  ['tests/mcpTourConditionList.test.ts', 'UPDATE_TOUR_ANCHOR_LIST'],
  ['tests/mcpWidgetCatalogue.test.ts', 'UPDATE_WIDGET_CATALOGUE'],
  ['tests/mcpWidgetConfigSchemas.test.ts', 'UPDATE_WIDGET_CONFIG_SCHEMAS'],
  ['tests/mcpWidgetFrameList.test.ts', 'UPDATE_WIDGET_FRAME_LIST'],
  ['tests/serverMirrorParity.test.ts', 'UPDATE_STUDENT_NAME_COPY'],
  ['tests/serverMirrorParity.test.ts', 'UPDATE_MODIFICATION_LEVELS_COPY'],
  ['tests/serverMirrorParity.test.ts', 'UPDATE_RUBRIC_RESCORE_COPY'],
  ['tests/supportStaffSharedCopy.test.ts', 'UPDATE_SUPPORT_STAFF_SHARED_COPY'],
  ['tests/tourAnchorRoutes.test.ts', 'UPDATE_TOUR_ANCHOR_LIST'],
  ['tests/webTourHealthSharedCopy.test.ts', 'UPDATE_WEB_TOUR_HEALTH_COPY'],
];
const GENERATOR_SOURCES =
  /^(locales\/|docs\/live-tours\/AUTHORING\.md$|pnpm-lock\.yaml$)|tsconfig\.json$/;
const REGENERATE_PASSES = 3;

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

const MANIFEST = 'extension/manifest.json';
const NAMED_FILES = 3;

export function extensionVersionNotice(files, baseVersions, root = '.') {
  try {
    const repo = resolve(root);
    const { version } = JSON.parse(readFileSync(`${repo}/${MANIFEST}`, 'utf8'));
    if (!baseVersions.includes(version)) return null;
    const imports = extensionImports(repo);
    const bundled = files.filter((f) => imports.has(f));
    if (!bundled.length) return null;
    const rest = bundled.length - NAMED_FILES;
    return `Notice: the Chrome extension imports ${bundled.slice(0, NAMED_FILES).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}, so CI may ask you to raise "version" in ${MANIFEST} (still ${version}).`;
  } catch (error) {
    return `Notice: could not check whether the extension version must rise: ${error.message}`;
  }
}

function versionsAt(base) {
  const [mergeBase] = git('merge-base', 'HEAD', base);
  return [mergeBase, base].flatMap((rev) => {
    try {
      const manifest = git('show', `${rev}:${MANIFEST}`).join('\n');
      return [JSON.parse(manifest).version];
    } catch {
      return [];
    }
  });
}

/** How far from the change, and how many, unit test files run locally; CI runs every affected one. */
export const TEST_REACH = {
  quick: { distance: 1, files: 40 },
  near: { distance: 3, files: 150 },
};

/**
 * The nearest tests to a change within a reach, and how many importing tests that leaves to CI.
 * @param {{ path: string, distance: number }[]} importing nearest first
 * @param {{ distance: number, files: number }} reach
 */
export function nearestTests(importing, reach) {
  const picked = importing
    .filter((test) => test.distance <= reach.distance)
    .slice(0, reach.files)
    .map((test) => test.path);
  return { picked, left: importing.length - picked.length };
}

/** The commands this set of files needs, in run order. */
export function planChecks(
  files,
  {
    lint = true,
    cloud = false,
    deleted = /** @type {string[]} */ ([]),
    tests = /** @type {string[] | null} */ (null),
  } = {}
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
  const gone = deleted.filter((f) => CODE.test(f));
  const goneIn = (dir) => gone.some((f) => f.startsWith(dir));
  const goneApp = gone.some(
    (f) => !f.startsWith('functions/') && !f.startsWith('extension/')
  );

  if (
    any(CODE) ||
    any(GENERATOR_SOURCES) ||
    gone.length ||
    deleted.some((f) => GENERATOR_SOURCES.test(f))
  )
    steps.push({
      name: 'generated files',
      cmd: pnpm(
        'exec',
        'vitest',
        'run',
        ...new Set(GENERATORS.map(([test]) => test))
      ),
      update: Object.fromEntries(GENERATORS.map(([, flag]) => [flag, '1'])),
    });
  if (pretty.length)
    steps.push({
      name: 'prettier',
      cmd: pnpm('exec', 'prettier', '--check', '--ignore-unknown', ...pretty),
    });
  if (lint && app.length)
    steps.push({
      name: 'lint (app)',
      cmd: ['node', 'scripts/lintFast.mjs', ...app],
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
  if (tests?.length)
    steps.push({
      name: 'unit tests (nearest)',
      cmd: pnpm('exec', 'vitest', 'run', ...tests),
    });
  else if (!tests && related.length)
    steps.push({
      name: 'unit tests (related)',
      cmd: pnpm('exec', 'vitest', 'related', '--run', ...related),
    });
  if (
    app.length ||
    fns.length ||
    ext.length ||
    any(/^(locales\/|storage\.rules$)/)
  )
    steps.push({
      name: 'guard tests',
      cmd: pnpm('exec', 'vitest', 'run', '--no-isolate', ...guardTests()),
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
  if (fns.length)
    steps.push({
      name: 'functions guard tests',
      cmd: pnpm(
        '-C',
        'functions',
        'exec',
        'vitest',
        'run',
        ...FUNCTIONS_GUARD_TESTS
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
    any(SHARED_TYPES) ||
    any(WIDGET_SCHEMA) ||
    goneApp ||
    (cloud && app.length)
  )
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

function run(cmd, env) {
  const r = spawnSync(cmd[0], cmd.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  return r.status === 0;
}

export function installIsStale(root = '.') {
  const read = (file) => {
    const path = `${root}/${file}`;
    return existsSync(path)
      ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
      : null;
  };
  const installed = read('node_modules/.pnpm/lock.yaml');
  return installed === null || installed !== read('pnpm-lock.yaml');
}

export function regenerate(step, exec = run, isStale = installIsStale) {
  for (let pass = 0; pass < REGENERATE_PASSES; pass++) {
    if (exec(step.cmd, step.env)) return true;
    if (isStale()) {
      console.log(
        '\nNot rewriting: installed packages differ from pnpm-lock.yaml. Run pnpm run install:all first.'
      );
      return false;
    }
    exec(step.cmd, { ...step.env, ...step.update });
  }
  return exec(step.cmd, step.env);
}

/** Runs one step with its output held back, so steps running side by side don't mix their lines. */
function runQuietly(step) {
  return new Promise((done) => {
    const start = Date.now();
    const child = spawn(step.cmd[0], step.cmd.slice(1), {
      env: { ...process.env, ...step.env },
      shell: process.platform === 'win32',
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => (output += error.message));
    child.on('close', (code) => {
      const seconds = ((Date.now() - start) / 1000).toFixed(1);
      console.log(
        `${code === 0 ? 'ok    ' : 'FAILED'} ${step.name} (${seconds}s)`
      );
      if (code !== 0) console.log(output);
      done(code === 0);
    });
  });
}

/**
 * Runs steps with at most `lanes` at once and returns the names that failed, in step order.
 * @param {{ name: string }[]} steps
 * @param {number} lanes
 * @param {(step: any) => Promise<boolean>} exec
 */
export async function runSteps(steps, lanes, exec = runQuietly) {
  const failed = new Set();
  const queue = [...steps];
  const lane = async () => {
    for (let step = queue.shift(); step; step = queue.shift())
      if (!(await exec(step))) failed.add(step.name);
  };
  await Promise.all(Array.from({ length: Math.max(1, lanes) }, lane));
  return steps.map((step) => step.name).filter((name) => failed.has(name));
}

const GB = 1024 ** 3;
const canRunSideBySide = () =>
  process.env.CLAUDE_CODE_REMOTE === 'true' &&
  availableParallelism() >= 4 &&
  totalmem() >= 12 * GB;

async function main() {
  const argv = process.argv.slice(2);
  const base =
    argv.find((a) => a.startsWith('--base='))?.slice(7) ?? 'origin/dev-paul';
  const reach = argv.includes('--quick') ? TEST_REACH.quick : TEST_REACH.near;
  let left = 0;
  const pickTests = (files) => {
    if (argv.includes('--all')) return null;
    const code = files.filter(
      (f) => CODE.test(f) && !f.startsWith('functions/')
    );
    const importing = importingTests(
      code,
      process.cwd(),
      git('ls-files', '--cached', '--others', '--exclude-standard').filter(
        (f) => existsSync(f)
      )
    );
    if (!importing) {
      if (!argv.includes('--quick')) return null;
      console.log('This change reaches every unit test; CI runs them all.');
      return code.filter(isRootTest);
    }
    const { picked, left: rest } = nearestTests(importing, reach);
    left = rest;
    return picked;
  };
  const plan = () => {
    const { files, deleted } = changedFiles(base);
    const steps = planChecks(files, {
      lint: !argv.includes('--no-lint'),
      cloud: process.env.CLAUDE_CODE_REMOTE === 'true',
      deleted,
      tests: pickTests(files),
    });
    return { files, steps };
  };
  let { files, steps } = plan();
  console.log(
    `${files.length} changed files since ${base}; ${steps.length} checks.`
  );
  const notice = () => {
    const line = extensionVersionNotice(
      changedFiles(base).files,
      versionsAt(base)
    );
    if (line) console.log(`\n${line}`);
  };
  if (argv.includes('--plan')) {
    for (const s of steps)
      console.log(
        `- ${s.name}: ${s.cmd.slice(0, 8).join(' ')}${s.cmd.length > 8 ? ' ...' : ''}`
      );
    notice();
    return;
  }
  const failed = [];
  const generated = steps.find((s) => s.update);
  if (argv.includes('--fix') && generated) {
    console.log(`\n== ${generated.name} (--fix)`);
    if (!regenerate(generated)) failed.push(generated.name);
    steps = plan().steps.filter((s) => !s.update);
  }
  if (canRunSideBySide()) {
    failed.push(...(await runSteps(steps, 2)));
  } else {
    for (const s of steps) {
      console.log(`\n== ${s.name}`);
      if (!run(s.cmd, s.env)) failed.push(s.name);
    }
  }
  console.log(
    failed.length ? `\nFailed: ${failed.join(', ')}` : '\nAll checks passed.'
  );
  if (failed.includes('generated files') && !argv.includes('--fix'))
    console.log('Run pnpm check:changed --fix to rewrite generated files.');
  if (left)
    console.log(
      `${left} test files further from the change were left to CI; --all runs them here.`
    );
  notice();
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
