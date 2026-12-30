import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  decideMode,
  prChecksRan,
  REQUIRED_PR_JOBS,
  runIsFromPr,
} from '@/.github/scripts/check-mode.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name: string) =>
  readFileSync(resolve(root, '.github/workflows', name), 'utf-8');

const passedJobs = [
  'Code Quality (lint-app 1/3)',
  'Code Quality (type-check + format + lint-functions)',
  'Unit Tests (shard 1/6)',
  'Unit Tests (functions)',
  'Unit Tests (count guard)',
  'Firestore Rules Tests (shard 1/4)',
  'Build',
  'E2E Tests',
].map((name) => ({ name, conclusion: 'success' }));

type ModeInput = Parameters<typeof decideMode>[0];

function input(overrides: Partial<ModeInput> = {}): ModeInput {
  return {
    full: false,
    backend: false,
    changedFiles: ['components/a.tsx'],
    headTree: 'tree1',
    mergedPrs: [{ number: 5, head: 'head1' }],
    treeOf: () => Promise.resolve('tree1'),
    baseIsInHead: () => Promise.resolve(true),
    successfulRuns: () => Promise.resolve([1]),
    jobsOf: () => Promise.resolve(passedJobs),
    ...overrides,
  };
}

describe('check-mode.mjs', () => {
  it('reuses a PR whose head had this exact tree and ran every check', async () => {
    expect(await decideMode(input())).toBe('reuse');
  });

  it('reuses the merge queue run on this exact commit, even with no matching PR', async () => {
    const queued = input({
      mergedPrs: [],
      queueRuns: () => Promise.resolve([9]),
    });
    expect(await decideMode(queued)).toBe('reuse');
    const partial = passedJobs.filter((job) => job.name !== 'Build');
    expect(
      await decideMode(
        input({
          mergedPrs: [],
          queueRuns: () => Promise.resolve([9]),
          jobsOf: () => Promise.resolve(partial),
        })
      )
    ).toBe('full');
  });

  it('runs everything when the trees differ, or no merged PR or passing run exists', async () => {
    expect(
      await decideMode(input({ treeOf: () => Promise.resolve('other') }))
    ).toBe('full');
    expect(await decideMode(input({ mergedPrs: [] }))).toBe('full');
    expect(
      await decideMode(input({ baseIsInHead: () => Promise.resolve(false) }))
    ).toBe('full');
    expect(
      await decideMode(input({ successfulRuns: () => Promise.resolve([]) }))
    ).toBe('full');
  });

  it('reuses a PR run that skipped rules tests because nothing they read changed', () => {
    const skipped = passedJobs.map((job) =>
      job.name.startsWith('Firestore Rules Tests')
        ? { ...job, conclusion: 'skipped' }
        : job
    );
    expect(prChecksRan(skipped)).toBe(true);
    expect(
      prChecksRan([
        ...skipped,
        { name: 'Firestore Rules Tests (shard 2/4)', conclusion: 'failure' },
      ])
    ).toBe(false);
  });

  it('asks only for the unit tests when the PR ran just the affected ones', async () => {
    const partial = passedJobs.map((job) =>
      job.name === 'Unit Tests (count guard)'
        ? { ...job, conclusion: 'skipped' }
        : job
    );
    const jobsOf = (jobs: typeof partial) =>
      decideMode(input({ jobsOf: () => Promise.resolve(jobs) }));
    expect(await jobsOf(partial)).toBe('units');
    expect(
      await jobsOf(
        partial.map((job) =>
          job.name === 'Build' ? { ...job, conclusion: 'failure' } : job
        )
      )
    ).toBe('full');
    expect(await jobsOf(partial.filter((job) => job.name !== 'Build'))).toBe(
      'full'
    );
  });

  it('never reuses a PR run that skipped a required check', async () => {
    const mustRun = REQUIRED_PR_JOBS.filter(
      (prefix) => prefix !== 'Firestore Rules Tests (shard '
    );
    const expected = (prefix: string) =>
      prefix === 'Unit Tests (count guard)' ? 'units' : 'full';
    for (const prefix of mustRun) {
      const jobs = passedJobs.map((job) =>
        job.name.startsWith(prefix) ? { ...job, conclusion: 'skipped' } : job
      );
      expect(prChecksRan(jobs)).toBe(false);
      expect(
        await decideMode(input({ jobsOf: () => Promise.resolve(jobs) }))
      ).toBe(expected(prefix));
    }
    expect(prChecksRan([{ name: 'E2E Tests', conclusion: 'success' }])).toBe(
      false
    );
    expect(
      prChecksRan(
        passedJobs
          .filter((job) => !job.name.startsWith('Unit Tests (functions)'))
          .filter((job) => !job.name.startsWith('Unit Tests (count guard)'))
          .concat({
            name: 'Unit Tests (functions + count guard)',
            conclusion: 'success',
          })
      )
    ).toBe(false);
  });

  it('takes docs mode only for docs-only changes that touch no backend target', async () => {
    const docs = ['docs/a.md', 'AGENT_BACKLOG.md'];
    expect(await decideMode(input({ changedFiles: docs, mergedPrs: [] }))).toBe(
      'docs'
    );
    expect(
      await decideMode(
        input({ changedFiles: docs, backend: true, mergedPrs: [] })
      )
    ).toBe('full');
    expect(
      await decideMode(
        input({
          changedFiles: [...docs, 'public/changelog.json'],
          mergedPrs: [],
        })
      )
    ).toBe('full');
    expect(await decideMode(input({ changedFiles: null, mergedPrs: [] }))).toBe(
      'full'
    );
    expect(await decideMode(input({ changedFiles: [], mergedPrs: [] }))).toBe(
      'full'
    );
  });

  it('runs everything on a full-backend dispatch', async () => {
    expect(await decideMode(input({ full: true }))).toBe('full');
  });
});

describe('firebase-dev-deploy.yml check modes', () => {
  const yaml = read('firebase-dev-deploy.yml');
  const job = (name: string) => {
    const start = yaml.indexOf(`\n  ${name}:\n`);
    const next = yaml.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
    return yaml.slice(start, next === -1 ? undefined : start + 1 + next);
  };

  it('gates the backend deploy on every check its mode runs', () => {
    const deploy = job('deploy');
    expect(deploy).toContain("needs.build.result == 'success'");
    expect(deploy).toContain(
      "(needs.rules.result == 'success' || ((needs.plan.outputs.mode == 'reuse' || needs.plan.outputs.mode == 'units') && needs.plan.outputs.release_rules != 'true'))"
    );
    expect(deploy).toContain(
      "(needs.plan.outputs.mode == 'reuse' || (needs.plan.outputs.mode == 'units' && needs.test-counts.result == 'success') || (needs.type-check.result == 'success' && needs.test-counts.result == 'success'))"
    );
    expect(deploy).toContain("&& needs.lint.result == 'success'");
  });

  it('still tests the minified rules in reuse mode when rules changed', () => {
    expect(job('rules')).toContain(
      "if: needs.plan.outputs.mode == 'full' || ((needs.plan.outputs.mode == 'reuse' || needs.plan.outputs.mode == 'units') && needs.plan.outputs.release_rules == 'true')"
    );
  });

  it('keeps format and unit tests in docs mode', () => {
    expect(job('lint')).toContain(
      "if: matrix.check != 'app' && needs.plan.outputs.mode != 'reuse' && needs.plan.outputs.mode != 'units'"
    );
    expect(job('test')).toContain("if: needs.plan.outputs.mode != 'reuse'");
    expect(job('functions-test')).toContain(
      "if: needs.plan.outputs.mode != 'reuse'"
    );
  });

  it('runs the full app lint after every merge, because a PR ran only the fast one', () => {
    const lint = job('lint');
    expect(lint).not.toMatch(/^ {4}if:/m);
    expect(lint).toContain(
      "if: matrix.check == 'app' && needs.plan.outputs.mode != 'docs'\n        run: NODE_OPTIONS=--max-old-space-size=7168 pnpm run lint:app"
    );
  });

  it('lets a started run finish and never drops a waiting push', () => {
    expect(yaml).toMatch(
      /^concurrency:\n {2}group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: false\n {2}queue: max\n/m
    );
    expect(yaml).not.toContain('cancel-in-progress: true');
  });

  it('stops a re-run of an older commit from landing last', () => {
    for (const name of ['deploy', 'deploy-hosting']) {
      const body = job(name);
      expect(body).toContain(
        '- name: Stop if a newer push superseded this one\n        if: github.run_attempt > 1\n'
      );
      const guard = body.indexOf(
        '- name: Stop if a newer push superseded this one'
      );
      expect(guard).toBeGreaterThan(-1);
      expect(guard).toBeLessThan(body.indexOf('- uses: actions/checkout@v6'));
      expect(body).toContain('actions: write');
    }
    expect(job('deploy')).toContain(
      'gh run cancel "$GITHUB_RUN_ID" -R "$GITHUB_REPOSITORY"'
    );
  });

  it('cancels the run from hosting only while the backend deploy has not started', () => {
    const body = job('deploy-hosting');
    expect(body).toContain('actions/runs/$GITHUB_RUN_ID/jobs');
    expect(body).toContain('select(.name == "deploy")');
    expect(body).toContain(
      '[[ "$deploy_status" != in_progress && "$deploy_status" != completed ]]'
    );
    const cancel = body.indexOf('gh run cancel');
    expect(cancel).toBeGreaterThan(
      body.indexOf('$deploy_status" != in_progress')
    );
    expect(body).toContain('echo "SUPERSEDED=true" >> "$GITHUB_ENV"');
    const steps = body.split('\n      - ').slice(2);
    for (const step of steps) {
      expect(step).toContain("if: env.SUPERSEDED != 'true'");
    }
  });

  it('starts plan by cancelling a superseded run', () => {
    const plan = job('plan');
    const guard = plan.split('\n      - ')[1];
    expect(guard).toContain('name: Stop if a newer push superseded this one');
    expect(guard).toContain('[[ "$status" == ahead ]]');
    expect(guard).toContain(
      'gh run cancel "$GITHUB_RUN_ID" -R "$GITHUB_REPOSITORY"'
    );
    expect(guard).toContain('exit 1');
    expect(plan).toContain('actions: write');
  });

  it('lets a superseded backend job cancel only after hosting has finished', () => {
    const deploy = job('deploy');
    const wait = deploy.indexOf('select(.name == "deploy-hosting")');
    expect(wait).toBeGreaterThan(-1);
    expect(deploy).toContain(
      '[[ "$hosting_status" == in_progress || "$hosting_status" == unknown ]] || break'
    );
    expect(deploy.indexOf('gh run cancel')).toBeGreaterThan(wait);
  });

  it('never pairs queue: max with cancel-in-progress, which GitHub rejects', () => {
    const groups = yaml.match(/^ +concurrency:\n(?: {6,}\S.*\n)+/gm) ?? [];
    expect(groups.length).toBeGreaterThan(0);
    expect(
      groups.filter(
        (group) =>
          group.includes('queue: max') &&
          group.includes('cancel-in-progress: true')
      )
    ).toEqual([]);
  });

  it('never lets a late older run evict a pending deploy', () => {
    for (const name of ['deploy', 'deploy-hosting']) {
      expect(job(name)).toContain(
        '      cancel-in-progress: false\n      queue: max\n'
      );
    }
  });

  it('treats an unexpected mode as full', () => {
    expect(yaml).toContain(
      '[[ "$mode" =~ ^(full|reuse|units|docs)$ ]] || mode=full'
    );
  });
});

describe('runIsFromPr', () => {
  const pr = { number: 5, head: 'h', headRef: 'feature', baseRef: 'dev-paul' };
  const base = (ref: string) => ({ ref });

  it('matches a run GitHub still lists under the PR', () => {
    expect(
      runIsFromPr(
        {
          head_branch: 'other',
          pull_requests: [{ number: 5, base: base('main') }],
        },
        pr
      )
    ).toBe(true);
  });

  it('matches a merged PR run that lists no PR or a newer PR on the same branch and base', () => {
    expect(runIsFromPr({ head_branch: 'feature', pull_requests: [] }, pr)).toBe(
      true
    );
    expect(
      runIsFromPr(
        {
          head_branch: 'feature',
          pull_requests: [{ number: 6, base: base('dev-paul') }],
        },
        pr
      )
    ).toBe(true);
  });

  it('rejects a run from another branch or one listed under a PR into another base', () => {
    expect(runIsFromPr({ head_branch: 'other', pull_requests: [] }, pr)).toBe(
      false
    );
    expect(
      runIsFromPr(
        {
          head_branch: 'feature',
          pull_requests: [{ number: 6, base: base('main') }],
        },
        pr
      )
    ).toBe(false);
  });
});

describe('pr-validation.yml merge queue', () => {
  const workflow = read('pr-validation.yml');

  it('runs PR Validation, and so the required summary check, for dev-paul queue groups', () => {
    expect(workflow).toMatch(/merge_group:\n\s+branches:\n\s+- dev-paul/);
    expect(workflow).toContain('compareCommits');
    expect(workflow).toContain('if (context.payload.merge_group) {');
  });

  it('keeps the rules decision a real boolean, so PRs still skip unneeded rules tests', () => {
    expect(workflow).toContain(
      'const complete = Boolean(pr) || files.length < 300;'
    );
  });

  it('never comments on a queue group, which has no PR to comment on', () => {
    expect(
      workflow.match(/if: \$\{\{ github\.event_name == 'pull_request' && /g)
    ).toHaveLength(2);
  });
});
