import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import {
  WAIT_JOB,
  centralHour,
  deployNowReason,
  findWaiting,
  lastFullDeploy,
} from '@/.github/scripts/waiting-functions.mjs';
import {
  lastToFinish,
  successfulRuns,
} from '@/.github/scripts/successful-runs.mjs';

const run = (id: number) => ({
  id,
  head_sha: `sha${id}`,
  head_branch: 'dev-paul',
  conclusion: 'success',
  created_at: `2026-12-29T1${id}:00:00Z`,
  updated_at: `2026-12-29T1${id}:10:00Z`,
});
type Run = ReturnType<typeof run>;
const listed = (path: string, filtered: Run[], every: Run[]) =>
  path.includes('status=success') ? filtered : every;
const jobsByRun =
  (waited: number[]) =>
  async (id: number): Promise<{ name: string; conclusion: string }[]> =>
    Promise.resolve([
      { name: 'build', conclusion: 'success' },
      {
        name: WAIT_JOB,
        conclusion: waited.includes(id) ? 'success' : 'skipped',
      },
    ]);

describe('lastFullDeploy', () => {
  it('is the newest success when nothing is waiting', async () => {
    expect(await lastFullDeploy([run(3), run(2)], jobsByRun([]))).toEqual({
      base: 'sha3',
      since: null,
    });
  });

  it('looks past every run that left functions waiting, to the oldest of them', async () => {
    expect(
      await lastFullDeploy([run(4), run(3), run(2), run(1)], jobsByRun([4, 3]))
    ).toEqual({ base: 'sha2', since: run(3).created_at });
  });

  it('counts a run from before this job existed as a full deploy', async () => {
    expect(
      await lastFullDeploy([run(1)], () => Promise.resolve([]))
    ).toMatchObject({ base: 'sha1' });
  });

  it('gives up when every run it can see left some waiting', async () => {
    expect(await lastFullDeploy([run(1)], jobsByRun([1]))).toBeNull();
  });

  it('is not fooled when the filtered run list is days old', async () => {
    const waiting = await findWaiting(
      (path: string) =>
        Promise.resolve(
          path.includes('/jobs')
            ? { jobs: [] }
            : { workflow_runs: listed(path, [run(1)], [run(3), run(1)]) }
        ),
      'dev-paul'
    );
    expect(waiting).toEqual({ base: 'sha3', since: null });
  });
});

describe('successfulRuns', () => {
  const read = (filtered: Run[], every: Run[], paths: string[] = []) =>
    successfulRuns((path: string) => {
      paths.push(path);
      return Promise.resolve({ workflow_runs: listed(path, filtered, every) });
    }, 'dev-paul');

  it('merges both lists, newest first, and drops runs that did not pass', async () => {
    const paths: string[] = [];
    const runs = await read(
      [run(2), run(1)],
      [{ ...run(4), conclusion: 'failure' }, run(3), run(2)],
      paths
    );
    expect(runs.map(({ id }) => id)).toEqual([3, 2, 1]);
    expect(paths.every((path) => path.includes('branch=dev-paul&'))).toBe(true);
  });

  it('finds the run that finished last, whatever order they started in', () => {
    const slow = { ...run(1), updated_at: '2026-12-29T23:00:00Z' };
    expect(lastToFinish([run(3), run(2), slow])?.id).toBe(1);
    expect(lastToFinish([])).toBeNull();
  });
});

describe('deployNowReason', () => {
  const afternoon = {
    branch: 'dev-paul',
    disabled: false,
    requested: false,
    labelled: false,
    waiting: { base: 'a', since: null as string | null },
    now: new Date('2026-12-29T20:00:00Z'),
  };

  it('lets shared changes wait on an ordinary afternoon', () => {
    expect(deployNowReason(afternoon)).toBe('');
  });

  it.each([
    ['another branch', { branch: 'dev-bailey' }],
    ['the off switch', { disabled: true }],
    ['a request', { requested: true }],
    ['the label', { labelled: true }],
    ['an unknown last deploy', { waiting: null }],
    ['the hour before the sweep', { now: new Date('2026-12-30T10:44:00Z') }],
    [
      'a wait of over a day',
      { waiting: { base: 'a', since: '2026-12-28T19:00:00Z' } },
    ],
  ])('deploys everything now for %s', (_, change) => {
    expect(deployNowReason({ ...afternoon, ...change })).not.toBe('');
  });

  it('reads the hour in Central time in winter and summer', () => {
    expect(centralHour(new Date('2026-12-30T08:10:00Z'))).toBe(2);
    expect(centralHour(new Date('2026-07-01T08:10:00Z'))).toBe(3);
    expect(centralHour(new Date('2026-12-30T06:00:00Z'))).toBe(0);
  });
});

describe('the workflows that rely on it', () => {
  const read = (name: string) =>
    readFileSync(`.github/workflows/${name}`, 'utf-8');

  it('keeps the job name the bookkeeping reads', () => {
    expect(read('firebase-dev-deploy.yml')).toContain(`\n  ${WAIT_JOB}:\n`);
  });

  it('blocks a release on functions that never ran on dev', () => {
    const yaml = read('pr-validation.yml');
    expect(yaml).toContain('node scripts/devFunctions.mjs release');
    expect(yaml.slice(yaml.indexOf('\n  summary:'))).toContain(
      'functions-on-dev,'
    );
  });
});
