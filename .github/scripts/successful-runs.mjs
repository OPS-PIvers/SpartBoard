#!/usr/bin/env node

import { fileURLToPath } from 'node:url';

export const DEPLOY_WORKFLOW = 'firebase-dev-deploy.yml';

/**
 * @typedef {{ id: number, head_sha: string, head_branch: string, conclusion: string | null, created_at: string, updated_at: string }} Run
 */

/**
 * The dev deploy's successful runs, newest first. GitHub's status=success list is sometimes days old,
 * so the unfiltered list is read too: a stale list only ever misses the newest runs.
 * @param {(path: string) => Promise<any>} api @param {string} [branch] @param {number} [count] @returns {Promise<Run[]>}
 */
export async function successfulRuns(api, branch = '', count = 100) {
  const on = branch ? `branch=${branch}&` : '';
  const route = `actions/workflows/${DEPLOY_WORKFLOW}/runs?${on}`;
  const lists = await Promise.all([
    api(`${route}status=success&per_page=${count}`),
    api(`${route}per_page=${count}`),
  ]);
  /** @type {Run[]} */
  const runs = lists.flatMap((list) => list.workflow_runs);
  const byId = new Map(
    runs
      .filter((run) => run.conclusion === 'success')
      .map((run) => [run.id, run])
  );
  return [...byId.values()].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
}

/** @param {Run[]} runs */
export const lastToFinish = (runs) =>
  runs.reduce(
    (/** @type {Run | null} */ last, run) =>
      last && Date.parse(last.updated_at) >= Date.parse(run.updated_at)
        ? last
        : run,
    null
  );

/** @param {string} path */
export async function fetchApi(path) {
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

/** `newest <branch>` prints that branch's last deployed commit; `last` prints "<branch> <commit>" for the last deploy of any branch. */
async function main() {
  const [command, branch] = process.argv.slice(2);
  if (command === 'newest' && branch) {
    const [run] = await successfulRuns(fetchApi, branch);
    process.stdout.write(`${run?.head_sha ?? ''}\n`);
  } else if (command === 'last') {
    const run = lastToFinish(await successfulRuns(fetchApi));
    process.stdout.write(run ? `${run.head_branch} ${run.head_sha}\n` : '\n');
  } else {
    process.stderr.write('usage: successful-runs.mjs newest <branch> | last\n');
    process.exitCode = 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
