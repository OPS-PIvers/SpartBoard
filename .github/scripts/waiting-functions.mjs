#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** A successful run in which this job ran left functions waiting; one that skipped it left none. */
export const WAIT_JOB = 'functions-waiting';
export const DEPLOY_NOW_LABEL = 'deploy-now';
const WORKFLOW = 'firebase-dev-deploy.yml';
const MAX_WAIT_MS = 24 * 60 * 60 * 1000;
const MAX_RUNS = 100;
const BEFORE_RELEASE_HOURS = [2, 3, 4, 5, 6];

/**
 * @typedef {{ id: number, head_sha: string, created_at: string }} Run
 * @typedef {{ name: string, conclusion: string | null }} Job
 * @typedef {{ base: string, since: string | null }} Waiting
 */

/**
 * Walks successful runs, newest first, to the last one that left nothing waiting.
 * @param {Run[]} runs @param {(id: number) => Promise<Job[]>} jobsOf @returns {Promise<Waiting | null>}
 */
export async function lastFullDeploy(runs, jobsOf) {
  let since = null;
  for (const run of runs) {
    const jobs = await jobsOf(run.id);
    const waited = jobs.some(
      (job) => job.name === WAIT_JOB && job.conclusion === 'success'
    );
    if (!waited) return { base: run.head_sha, since };
    since = run.created_at;
  }
  return null;
}

/** @param {Date} now */
export function centralHour(now) {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(now)
  );
}

/**
 * Why everything waiting deploys with this push, or '' when shared changes may wait.
 * @param {{ branch: string, disabled: boolean, requested: boolean, labelled: boolean, waiting: Waiting | null, now: Date }} input
 */
export function deployNowReason({
  branch,
  disabled,
  requested,
  labelled,
  waiting,
  now,
}) {
  if (branch !== 'dev-paul') return 'only dev-paul lets functions wait';
  if (disabled) return 'the HOLD_FUNCTIONS variable is 0';
  if (requested) return 'someone asked for the waiting functions';
  if (labelled) return `a merged PR has the ${DEPLOY_NOW_LABEL} label`;
  if (!waiting) return "the last full deploy couldn't be found";
  if (BEFORE_RELEASE_HOURS.includes(centralHour(now)))
    return 'the morning release is next';
  if (waiting.since && now.getTime() - Date.parse(waiting.since) > MAX_WAIT_MS)
    return 'functions have waited a day';
  return '';
}

/** @param {(path: string) => Promise<any>} api @param {string} branch */
export async function findWaiting(api, branch) {
  const { workflow_runs: runs } = await api(
    `actions/workflows/${WORKFLOW}/runs?branch=${branch}&status=success&per_page=${MAX_RUNS}`
  );
  return lastFullDeploy(
    runs,
    async (id) =>
      (await api(`actions/runs/${id}/jobs?filter=latest&per_page=100`)).jobs
  );
}

const git = (/** @type {string[]} */ ...args) =>
  execFileSync('git', args, { encoding: 'utf-8' }).trim();

/** @param {string} path */
async function fetchApi(path) {
  const response = await fetch(
    `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`,
    {
      headers: {
        authorization: `Bearer ${process.env.GH_TOKEN}`,
        accept: 'application/vnd.github+json',
      },
    }
  );
  if (!response.ok) throw new Error(`GET ${path} -> ${response.status}`);
  return response.json();
}

/** @param {string} base */
async function mergedWithLabel(base) {
  const merges = git('rev-list', '--first-parent', `${base}..HEAD`)
    .split('\n')
    .filter(Boolean);
  const labels = await Promise.all(
    merges.map(async (sha) =>
      (await fetchApi(`commits/${sha}/pulls`)).flatMap(
        (
          /** @type {{ merged_at: string | null, labels: { name: string }[] }} */ pr
        ) => (pr.merged_at ? pr.labels.map((label) => label.name) : [])
      )
    )
  );
  return labels.flat().includes(DEPLOY_NOW_LABEL);
}

async function main() {
  const [branch = '', lastRun = ''] = process.argv.slice(2);
  let waiting = null;
  let reason;
  try {
    if (branch === 'dev-paul') waiting = await findWaiting(fetchApi, branch);
    reason = deployNowReason({
      branch,
      disabled: process.env.HOLD_FUNCTIONS === '0',
      requested: process.env.DEPLOY_WAITING === 'true',
      labelled:
        branch === 'dev-paul' && lastRun
          ? await mergedWithLabel(lastRun)
          : false,
      waiting,
      now: new Date(),
    });
  } catch (error) {
    reason = `the check failed: ${error instanceof Error ? error.message : error}`;
  }
  process.stderr.write(
    reason
      ? `Shared function changes deploy now: ${reason}.\n`
      : 'Shared function changes may wait for the nightly deploy.\n'
  );
  const out = `functions_base=${waiting?.base ?? ''}\nmay_wait=${reason === ''}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
