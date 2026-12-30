#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findWaiting } from '../.github/scripts/waiting-functions.mjs';

const REPO = process.env.GITHUB_REPOSITORY || 'OPS-PIvers/SpartBoard';
const WORKFLOW = 'firebase-dev-deploy.yml';
const RELEASE_WAIT_MS = 40 * 60_000;
const RUNTIME_FILE = /^functions\/(?!.*(\.(test|spec)\.ts|\.md)$)/;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const run = (
  /** @type {string} */ command,
  /** @type {string[]} */ args,
  /** @type {import('node:child_process').ExecFileSyncOptions} */ options = {}
) =>
  String(
    execFileSync(command, args, {
      cwd: root,
      maxBuffer: 64 * 1024 * 1024,
      ...options,
    })
  ).trim();
const git = (/** @type {string[]} */ ...args) => run('git', args);
const api = async (/** @type {string} */ route) =>
  JSON.parse(run('gh', ['api', `repos/${REPO}/${route}`]));

const lines = (/** @type {string} */ text) => text.split('\n').filter(Boolean);
const isAncestor = (/** @type {string} */ a, /** @type {string} */ b) => {
  try {
    git('merge-base', '--is-ancestor', a, b);
    return true;
  } catch {
    return false;
  }
};

/** @param {string} from @param {string} to */
function mergesTouchingFunctions(from, to) {
  return lines(
    git('log', '--first-parent', '--format=%H%x09%s', `${from}..${to}`)
  )
    .map((line) => {
      const [sha, subject] = line.split('\t');
      return {
        sha,
        subject,
        files: lines(git('diff', '--name-only', `${sha}^1`, sha)),
      };
    })
    .filter(({ files }) => files.some((file) => RUNTIME_FILE.test(file)));
}

/** @param {{ sha: string, files: string[] }} merge @returns {string[] | 'ALL'} */
function functionsLeftWaiting({ sha, files }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dev-functions-'));
  const old = (/** @type {string} */ name) => {
    const file = path.join(dir, path.basename(name));
    writeFileSync(file, git('show', `${sha}^1:functions/${name}`));
    return file;
  };
  try {
    return JSON.parse(
      run('node', ['.github/scripts/affected-functions.mjs', '.', '--split'], {
        input: files.join('\n'),
        stdio: ['pipe', 'pipe', 'ignore'],
        env: {
          ...process.env,
          AFFECTED_FUNCTIONS_OLD_INDEX: old('src/index.ts'),
          AFFECTED_FUNCTIONS_OLD_FEATURE_MISSING_DOC: old(
            'src/featureMissingDoc.ts'
          ),
          AFFECTED_FUNCTIONS_OLD_PACKAGE: old('package.json'),
          AFFECTED_FUNCTIONS_OLD_LOCKFILE: old('pnpm-lock.yaml'),
        },
      })
    ).wait;
  } catch {
    return 'ALL';
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function lastDeployed() {
  const { workflow_runs: runs } = await api(
    `actions/workflows/${WORKFLOW}/runs?branch=dev-paul&status=success&per_page=1`
  );
  return runs[0]?.head_sha ?? '';
}

async function deployInProgress() {
  const { workflow_runs: runs } = await api(
    `actions/workflows/${WORKFLOW}/runs?branch=dev-paul&per_page=20`
  );
  return runs.some(
    (/** @type {{ status: string }} */ { status }) => status !== 'completed'
  );
}

function requestDeploy() {
  run('gh', [
    'api',
    '-X',
    'POST',
    `repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
    '-f',
    'ref=dev-paul',
    '-F',
    'inputs[deploy_waiting]=true',
  ]);
  console.log(
    `Deploying them to dev now. It takes about 15 minutes: https://github.com/${REPO}/actions/workflows/${WORKFLOW}`
  );
}

async function unprovenMerges() {
  const waiting = await findWaiting(api, 'dev-paul');
  if (!waiting) throw new Error("couldn't find the last full dev deploy");
  const shipped = git('merge-base', 'HEAD', 'origin/dev-paul');
  return isAncestor(shipped, waiting.base)
    ? []
    : mergesTouchingFunctions(waiting.base, shipped);
}

async function release() {
  const deadline = Date.now() + RELEASE_WAIT_MS;
  let deploying = await deployInProgress();
  let unproven = await unprovenMerges();
  while (unproven.length > 0 && deploying && Date.now() < deadline) {
    console.log('A dev deploy is still going. Checking again in a minute.');
    await new Promise((resolve) => setTimeout(resolve, 60_000));
    git('fetch', '--quiet', 'origin', 'dev-paul');
    deploying = await deployInProgress();
    unproven = await unprovenMerges();
  }
  if (unproven.length === 0) {
    console.log('Every function change in this release has run on dev.');
    return;
  }
  console.log(
    `::error::${unproven.length} merge(s) in this release changed functions that haven't all deployed to dev. Run "pnpm dev:functions deploy", wait for that run to pass, then re-run this job.`
  );
  unproven.forEach(({ sha, subject }) =>
    console.log(`  ${sha.slice(0, 8)} ${subject}`)
  );
  process.exitCode = 1;
}

/** @param {boolean} deploy */
async function status(deploy) {
  git('fetch', '--quiet', 'origin', 'dev-paul');
  const waiting = await findWaiting(api, 'dev-paul');
  const deployed = await lastDeployed();
  if (!waiting) {
    console.log("Couldn't find the last full dev deploy.");
    if (deploy) requestDeploy();
    return;
  }
  const undeployed = !isAncestor('origin/dev-paul', deployed);
  const deploying = undeployed && (await deployInProgress());
  if (undeployed)
    console.log(
      deploying
        ? 'The newest merge is still deploying to dev. Check again when it finishes.'
        : "The newest merge isn't on dev, because its run failed or was cancelled."
    );
  if (!waiting.since) {
    console.log('No functions are waiting for the nightly deploy.');
    if (deploy && undeployed && !deploying) requestDeploy();
    return;
  }
  console.log('These merges have functions waiting for the nightly deploy:');
  for (const merge of mergesTouchingFunctions(waiting.base, deployed)) {
    const names = functionsLeftWaiting(merge);
    if (names.length === 0) continue;
    const what =
      names === 'ALL'
        ? 'any function it changed only through shared code'
        : `${names.length} functions: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ', and more' : ''}`;
    console.log(`  ${merge.sha.slice(0, 8)} ${merge.subject}\n    ${what}`);
  }
  if (deploy) requestDeploy();
  else console.log('Deploy them now with: pnpm dev:functions deploy');
}

const command = process.argv[2] ?? 'status';
if (command === 'status') await status(false);
else if (command === 'deploy') await status(true);
else if (command === 'release') await release();
else {
  console.error('usage: devFunctions.mjs [status | deploy | release]');
  process.exit(2);
}
