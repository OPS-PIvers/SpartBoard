/**
 * Regression test: the firebase deploy retry wrapper must treat the
 * firebaserules `/releases` 409 as transient.
 *
 * Bug (2026-09-21): dev-paul deploys failed from 16:30Z onward, so the
 * preview channel kept serving a three-hour-old bundle and a merged UI
 * change (#3214) looked like it had never shipped. Every failure was the
 * same line —
 * `Request to https://firebaserules.googleapis.com/v1/projects/<id>/releases
 * had HTTP Error: 409, Requested entity already exists` — and the wrapper
 * classified it as a real error and exited without retrying. The
 * "Deploy to Firebase Preview Channel" step runs after the backend deploy,
 * so it was skipped on every one of those runs.
 *
 * The 409 is an echo, not a conflict: firebase-tools'
 * `updateOrCreateRelease` PATCHes the existing release and, on any thrown
 * error, falls back to POSTing a new one, which 409s precisely because the
 * release exists. The swallowed PATCH failure is the real error.
 *
 * The assertions run the pattern through the script's own assignment lines
 * and `grep -qiE`, so neither a quoting change nor a JS/ERE dialect
 * difference can make the test pass where the deploy would fail.
 */
import { describe, it, expect } from 'vitest';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const scriptPath = resolve(
  repoRoot,
  '.github/scripts/firebase-deploy-with-retry.sh'
);

// The pattern is composed from four assignments, so evaluate them as bash
// rather than reading either one as a literal.
function patternAssignments(): string {
  const lines = readFileSync(scriptPath, 'utf-8')
    .split('\n')
    .filter((line) =>
      /^(RULES_RELEASE_409|INVOKER_IAM|CPU_QUOTA|TRANSIENT_PATTERN)=/.test(line)
    );
  if (lines.length !== 4) {
    throw new Error(
      `expected RULES_RELEASE_409, INVOKER_IAM, CPU_QUOTA and TRANSIENT_PATTERN assignments, found ${lines.length}`
    );
  }
  return lines.join('\n');
}

// Mirrors the script's own `grep -qiE "$TRANSIENT_PATTERN" "$LOG_FILE"`.
function classifiedTransient(logLine: string): boolean {
  const result = spawnSync(
    'bash',
    ['-c', `${patternAssignments()}\ngrep -qiE "$TRANSIENT_PATTERN"`],
    {
      input: logLine,
    }
  );
  return result.status === 0;
}

const RULES_RELEASE_409 =
  'Error: Request to https://firebaserules.googleapis.com/v1/projects/spartboard/releases had HTTP Error: 409, Requested entity already exists';

describe('firebase-deploy-with-retry.sh transient classification', () => {
  it('retries the firebaserules /releases 409 that stalled the dev preview', () => {
    expect(classifiedTransient(RULES_RELEASE_409)).toBe(true);
  });

  it('still retries the 5xx and socket signatures the wrapper was written for', () => {
    expect(
      classifiedTransient(
        'Error: Request to https://firestore.googleapis.com had HTTP Error: 503'
      )
    ).toBe(true);
    expect(classifiedTransient('Error: read ECONNRESET')).toBe(true);
  });

  it('retries the Cloud Run invoker IAM flake', () => {
    expect(
      classifiedTransient(
        'Error: Failed to get the IAM Policy on the Service projects/spartboard/locations/us-central1/services/foo'
      )
    ).toBe(true);
  });

  it('retries the Cloud Run CPU quota failure from a large functions rollout', () => {
    expect(
      classifiedTransient(
        'Could not create or update Cloud Run service setgoogletaskssyncv1, Container Healthcheck failed. Quota exceeded for total allowable CPU per project per region.'
      )
    ).toBe(true);
  });

  it('retries the bogus Storage-not-set-up error seen during a firebaserules outage', () => {
    expect(
      classifiedTransient(
        "Error: Firebase Storage has not been set up on project 'spartboard'. Go to https://console.firebase.google.com/project/spartboard/storage and click 'Get Started' to set up Firebase Storage."
      )
    ).toBe(true);
  });

  it('does not retry a 409 from another service', () => {
    expect(
      classifiedTransient(
        'Error: Request to https://cloudfunctions.googleapis.com/v2/projects/spartboard/locations/us-central1/functions had HTTP Error: 409, Requested entity already exists'
      )
    ).toBe(false);
  });

  it('does not retry a real deploy error', () => {
    expect(
      classifiedTransient(
        'Error: Compilation errors in firestore.rules:\n[E] 42:3 - Unexpected.'
      )
    ).toBe(false);
    expect(
      classifiedTransient(
        'Error: HTTP Error: 403, The caller does not have permission'
      )
    ).toBe(false);
  });
});

// Runs the script against stub pnpm/node/sleep that replay scripted deploy
// outcomes, and returns each `--only` the script deployed.
function runWithStubbedDeploys(
  outcomes: { exit: number; log: string }[],
  deployOnly?: string,
  {
    checkExits = {},
    manifest = '',
  }: { checkExits?: { pre?: number; post?: number }; manifest?: string } = {}
): {
  status: number | null;
  onlys: string[];
  checks: string[];
  stdout: string;
} {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-retry-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  outcomes.forEach((o, i) => {
    writeFileSync(join(dir, `log${i + 1}`), o.log);
    writeFileSync(join(dir, `exit${i + 1}`), String(o.exit));
  });
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub(
    'pnpm',
    [
      `n=$(( $(cat "${dir}/count" 2>/dev/null || echo 0) + 1 )); echo $n > "${dir}/count"`,
      `while [[ $# -gt 0 ]]; do [[ $1 == --only ]] && echo "$2" >> "${dir}/onlys"; shift; done`,
      `cat "${dir}/log$n" 2>/dev/null; exit $(cat "${dir}/exit$n" 2>/dev/null || echo 0)`,
    ].join('\n')
  );
  // codebases.mjs runs for real (against `manifest`); the delete and label checks are recorded.
  stub(
    'node',
    [
      `[[ $1 == *codebases.mjs ]] && exec "${process.execPath}" "$@"`,
      `[[ $1 == *function-delete-check.mjs ]] || exit 0`,
      `echo "$2 \${4:-}" >> "${dir}/checks"`,
      `[[ $2 == pre ]] && exit ${checkExits.pre ?? 0}`,
      `exit ${checkExits.post ?? 0}`,
    ].join('\n')
  );
  if (manifest) {
    mkdirSync(join(dir, 'functions'));
    writeFileSync(join(dir, 'functions/codebases.json'), manifest);
  }
  stub('sleep', 'exit 0');
  const result = spawnSync('bash', [scriptPath, 'demo'], {
    cwd: dir,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      RELEASE_FIRESTORE_RULES: 'false',
      GITHUB_STEP_SUMMARY: '',
      ...(deployOnly === undefined ? {} : { FIREBASE_DEPLOY_ONLY: deployOnly }),
    },
  });
  const read = (name: string) => {
    try {
      return readFileSync(join(dir, name), 'utf-8').trim().split('\n');
    } catch {
      return [];
    }
  };
  const onlys = read('onlys');
  const checks = read('checks');
  rmSync(dir, { recursive: true, force: true });
  return {
    status: result.status,
    onlys,
    checks,
    stdout: String(result.stdout),
  };
}

describe('firebase-deploy-with-retry.sh CPU quota retry', () => {
  it('names the quota-failed functions on the retry so the CLI cannot skip them, then runs a full pass', () => {
    const quotaLog = [
      'Could not create or update Cloud Run service setgoogletaskssyncv1, Container Healthcheck failed. Quota exceeded for total allowable CPU per project per region.',
      '- Error Failed to update function setGoogleTasksSyncV1 in region us-central1',
      '- Error Failed to update function revokeSpotifyAuth in region us-central1',
    ].join('\n');
    const { status, onlys } = runWithStubbedDeploys([
      { exit: 2, log: quotaLog },
      { exit: 0, log: '' },
      { exit: 0, log: '' },
    ]);
    expect(status).toBe(0);
    expect(onlys).toEqual([
      'functions,firestore:indexes,storage',
      'functions:default:revokeSpotifyAuth,functions:default:setGoogleTasksSyncV1,firestore:indexes,storage',
      'functions,firestore:indexes,storage',
    ]);
  });

  it('names a lone quota-failed function from the summary block', () => {
    const quotaLog = [
      'Could not create or update Cloud Run service setgoogletaskssyncv1, Container Healthcheck failed. Quota exceeded for total allowable CPU per project per region.',
      '',
      'Functions deploy had errors with the following functions:',
      '\tsetGoogleTasksSyncV1(us-central1)',
      '',
      'Error: There was an error deploying functions',
    ].join('\n');
    const { status, onlys } = runWithStubbedDeploys([
      { exit: 2, log: quotaLog },
      { exit: 0, log: '' },
      { exit: 0, log: '' },
    ]);
    expect(status).toBe(0);
    expect(onlys).toEqual([
      'functions,firestore:indexes,storage',
      'functions:default:setGoogleTasksSyncV1,firestore:indexes,storage',
      'functions,firestore:indexes,storage',
    ]);
  });

  it('retries a container import failure on the quota retry, as in run 40517899145', () => {
    const quotaLog = [
      'Could not create or update Cloud Run service getviewasdrivetokenv1, Container Healthcheck failed. Quota exceeded for total allowable CPU per project per region.',
      '- Error Failed to update function getViewAsDriveTokenV1 in region us-central1',
      '- Error Failed to update function lookupSpeakReferencesV1 in region us-central1',
    ].join('\n');
    const importLog = [
      'Could not create or update Cloud Run service lookupspeakreferencesv1. Container import failed.',
      '- Error Failed to update function lookupSpeakReferencesV1 in region us-central1',
    ].join('\n');
    const { status, onlys } = runWithStubbedDeploys([
      { exit: 2, log: quotaLog },
      { exit: 2, log: importLog },
      { exit: 0, log: '' },
      { exit: 0, log: '' },
    ]);
    expect(status).toBe(0);
    expect(onlys).toEqual([
      'functions,firestore:indexes,storage',
      'functions:default:getViewAsDriveTokenV1,functions:default:lookupSpeakReferencesV1,firestore:indexes,storage',
      'functions:default:getViewAsDriveTokenV1,functions:default:lookupSpeakReferencesV1,firestore:indexes,storage',
      'functions,firestore:indexes,storage',
    ]);
  });

  it('skips the deletes pass after a quota retry of a named-functions deploy', () => {
    const quotaLog = [
      'Could not create or update Cloud Run service fetchlinkpreview, Container Healthcheck failed. Quota exceeded for total allowable CPU per project per region.',
      '- Error Failed to update function fetchLinkPreview in region us-central1',
    ].join('\n');
    const { status, onlys } = runWithStubbedDeploys(
      [
        { exit: 2, log: quotaLog },
        { exit: 0, log: '' },
      ],
      'functions:default:fetchLinkPreview,functions:default:fetchImportImage,storage'
    );
    expect(status).toBe(0);
    expect(onlys).toEqual([
      'functions:default:fetchLinkPreview,functions:default:fetchImportImage,storage',
      'functions:default:fetchLinkPreview,storage',
    ]);
  });

  it('fails a first-attempt container import failure without retrying', () => {
    expect(
      classifiedTransient(
        'Could not create or update Cloud Run service lookupspeakreferencesv1. Container import failed.'
      )
    ).toBe(false);
    const { status, onlys } = runWithStubbedDeploys([
      {
        exit: 2,
        log: [
          'Could not create or update Cloud Run service lookupspeakreferencesv1. Container import failed.',
          '- Error Failed to update function lookupSpeakReferencesV1 in region us-central1',
        ].join('\n'),
      },
    ]);
    expect(status).toBe(2);
    expect(onlys).toHaveLength(1);
  });

  it('fails instead of retrying blind when a quota error names no function', () => {
    const { status, onlys } = runWithStubbedDeploys([
      {
        exit: 2,
        log: 'Quota exceeded for total allowable CPU per project per region.\nError: There was an error deploying functions',
      },
    ]);
    expect(status).toBe(2);
    expect(onlys).toHaveLength(1);
  });

  it('still fails a real deploy error without retrying', () => {
    const { status, onlys } = runWithStubbedDeploys([
      { exit: 2, log: 'Error: Failed to load function definition from source' },
    ]);
    expect(status).toBe(2);
    expect(onlys).toHaveLength(1);
  });
});

describe('firebase-deploy-with-retry.sh quota wait summary', () => {
  const wait = (fn: string) =>
    `⚠  functions: Got "Quota Exceeded" error while trying to update projects/demo/locations/us-central1/functions/${fn}. Waiting to retry...`;

  it('totals the rate-limit waits across attempts in one line', () => {
    const { status, stdout } = runWithStubbedDeploys([
      {
        exit: 2,
        log: [wait('alpha'), wait('beta'), 'Error: HTTP Error: 503'].join('\n'),
      },
      { exit: 0, log: [wait('alpha'), wait('gamma')].join('\n') },
    ]);
    expect(status).toBe(0);
    expect(stdout).toContain(
      '::notice::Cloud Functions rate limit: 4 quota waits across 3 functions, all retried by the Firebase CLI.'
    );
  });

  it('says nothing when no wait happened', () => {
    const { stdout } = runWithStubbedDeploys([{ exit: 0, log: '' }]);
    expect(stdout).not.toContain('rate limit');
  });
});

// Runs only the rules release against a stub node that replays scripted
// releaseFirestoreRules.mjs outcomes, and returns how many releases ran.
function runRulesRelease(outcomes: { exit: number; log: string }[]): {
  status: number | null;
  releases: number;
  sleeps: string[];
} {
  const dir = mkdtempSync(join(tmpdir(), 'rules-release-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  outcomes.forEach((o, i) => {
    writeFileSync(join(dir, `log${i + 1}`), o.log);
    writeFileSync(join(dir, `exit${i + 1}`), String(o.exit));
  });
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub(
    'node',
    [
      '[[ $1 == scripts/releaseFirestoreRules.mjs ]] || exit 0',
      `n=$(( $(cat "${dir}/count" 2>/dev/null || echo 0) + 1 )); echo $n > "${dir}/count"`,
      `cat "${dir}/log$n" 2>/dev/null; exit $(cat "${dir}/exit$n" 2>/dev/null || echo 0)`,
    ].join('\n')
  );
  stub('sleep', `echo "$1" >> "${dir}/sleeps"`);
  const result = spawnSync('bash', [scriptPath, 'demo'], {
    cwd: dir,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      FIREBASE_DEPLOY_ONLY: '',
      RELEASE_FIRESTORE_RULES: 'true',
    },
  });
  const read = (name: string) => {
    try {
      return readFileSync(join(dir, name), 'utf-8').trim();
    } catch {
      return '';
    }
  };
  const releases = Number(read('count') || 0);
  const sleeps = read('sleeps').split('\n').filter(Boolean);
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, releases, sleeps };
}

describe('firebase-deploy-with-retry.sh rules release retry', () => {
  const outage = {
    exit: 1,
    log: 'ERROR: every release request shape was rejected:\n  PATCH /projects/demo/releases/cloud.firestore -> 503 {"code": 503}',
  };

  it('waits out a firebaserules outage longer than the script retries, as in run 40790168222', () => {
    const { status, releases, sleeps } = runRulesRelease([
      outage,
      outage,
      { exit: 0, log: 'released via "what the CLI sends"' },
    ]);
    expect(status).toBe(0);
    expect(releases).toBe(3);
    expect(sleeps).toEqual(['60', '120']);
  });

  it('waits out a 30 minute outage, as in prod runs 44238939254 and 44314799654, then gives up', () => {
    const { status, releases, sleeps } = runRulesRelease(
      Array.from({ length: 10 }, () => outage)
    );
    expect(status).toBe(1);
    expect(releases).toBe(9);
    expect(sleeps.reduce((sum, s) => sum + Number(s), 0)).toBe(1800);
  });

  it('retries the :test 503 seen in prod run 44314799654', () => {
    const { status, releases } = runRulesRelease([
      {
        exit: 1,
        log: 'POST /projects/demo:test -> 503; retrying in 8s (attempt 3/4)\nERROR: POST /projects/demo:test -> 503 {"code": 503}',
      },
      { exit: 0, log: 'released' },
    ]);
    expect(status).toBe(0);
    expect(releases).toBe(2);
  });

  it('does not retry a release the API refuses', () => {
    const { status, releases } = runRulesRelease([
      {
        exit: 1,
        log: 'POST /projects/demo:test -> 503; retrying in 2s (attempt 1/4)\nERROR: every release request shape was rejected:\n  PATCH /projects/demo/releases/cloud.firestore -> 400 {"code": 400}',
      },
    ]);
    expect(status).toBe(1);
    expect(releases).toBe(1);
  });

  it('retries a release whose connection dropped', () => {
    const { status, releases } = runRulesRelease([
      {
        exit: 1,
        log: 'ERROR: GET /projects/demo/releases/cloud.firestore -> fetch failed',
      },
      { exit: 0, log: 'released' },
    ]);
    expect(status).toBe(0);
    expect(releases).toBe(2);
  });
});

// Runs the CLI deploy and the rules release together against stubs; returns what each did.
function runDeployAndRelease(
  deployExit: number,
  releaseExit: number,
  preCheckExit = 0
) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-and-release-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  // The deploy waits until the release has started, which only works when the two run at once.
  stub(
    'pnpm',
    [
      `for _ in $(seq 100); do [[ -f "${dir}/released" ]] && break; /bin/sleep 0.05; done`,
      `[[ -f "${dir}/released" ]] && echo yes > "${dir}/overlapped"`,
      'echo "Error: Compilation errors in index.ts"',
      `exit ${deployExit}`,
    ].join('\n')
  );
  stub(
    'node',
    [
      `[[ $1 == *function-delete-check.mjs && $2 == pre ]] && exit ${preCheckExit}`,
      '[[ $1 == scripts/releaseFirestoreRules.mjs ]] || exit 0',
      `touch "${dir}/released"`,
      `echo "release ran"; exit ${releaseExit}`,
    ].join('\n')
  );
  stub('sleep', 'exit 0');
  const result = spawnSync('bash', [scriptPath, 'demo'], {
    cwd: dir,
    encoding: 'utf-8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      FIREBASE_DEPLOY_ONLY: 'functions',
      RELEASE_FIRESTORE_RULES: 'true',
    },
  });
  const overlapped = (() => {
    try {
      return readFileSync(join(dir, 'overlapped'), 'utf-8').trim() === 'yes';
    } catch {
      return false;
    }
  })();
  const released = existsSync(join(dir, 'released'));
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, stdout: result.stdout, overlapped, released };
}

describe('firebase-deploy-with-retry.sh rules release beside the deploy', () => {
  it('releases the rules while the CLI deploy runs and prints the release log', () => {
    const { status, stdout, overlapped } = runDeployAndRelease(0, 0);
    expect(status).toBe(0);
    expect(overlapped).toBe(true);
    expect(stdout).toContain('release ran');
  });

  it('fails when the release fails even though the deploy passed', () => {
    expect(runDeployAndRelease(0, 1).status).toBe(1);
  });

  it('keeps the deploy failure when the release passed', () => {
    expect(runDeployAndRelease(3, 0).status).toBe(3);
  });

  it('releases no rules when the function delete check fails', () => {
    const { status, released } = runDeployAndRelease(0, 0, 1);
    expect(status).toBe(1);
    expect(released).toBe(false);
  });
});

describe('firebase-deploy-with-retry.sh function codebases', () => {
  const quotaLog = [
    'Could not create or update Cloud Run service orgadminv1, Container Healthcheck failed. Quota exceeded for total allowable CPU per project per region.',
    '',
    'Functions deploy had errors with the following functions:',
    '\tadmin:orgAdminV1(us-central1)',
    '\tfetchLinkPreview(us-central1)',
  ].join('\n');

  it('retries failed functions under their own codebase, never as a bare default name', () => {
    const { status, onlys } = runWithStubbedDeploys(
      [
        { exit: 2, log: quotaLog },
        { exit: 0, log: '' },
        { exit: 0, log: '' },
      ],
      'functions,storage',
      { manifest: '{ "codebases": { "admin": ["orgAdminV1"] } }' }
    );
    expect(status).toBe(0);
    expect(onlys).toEqual([
      'functions,storage',
      'functions:default:fetchLinkPreview,functions:admin:orgAdminV1,storage',
      'functions,storage',
    ]);
  });

  it('runs the delete check before every attempt and the label check once after', () => {
    const { status, checks } = runWithStubbedDeploys(
      [
        { exit: 2, log: quotaLog },
        { exit: 0, log: '' },
        { exit: 0, log: '' },
      ],
      'functions,storage'
    );
    expect(status).toBe(0);
    expect(checks).toEqual([
      'pre functions,storage',
      'pre functions:default:fetchLinkPreview,functions:default:orgAdminV1,storage',
      'pre functions,storage',
      'post functions,storage',
    ]);
  });

  it('deploys nothing when the delete check fails', () => {
    const { status, onlys, checks } = runWithStubbedDeploys(
      [{ exit: 0, log: '' }],
      'functions:admin,storage',
      { checkExits: { pre: 1 } }
    );
    expect(status).toBe(1);
    expect(onlys).toEqual([]);
    expect(checks).toEqual(['pre functions:admin,storage']);
  });

  it('fails a deploy whose live labels do not match the manifest afterwards', () => {
    const { status, onlys } = runWithStubbedDeploys(
      [{ exit: 0, log: '' }],
      'functions',
      { checkExits: { post: 1 } }
    );
    expect(status).toBe(1);
    expect(onlys).toEqual(['functions']);
  });

  it('retries the delete check when live functions cannot be listed', () => {
    const { status, onlys, checks } = runWithStubbedDeploys(
      [{ exit: 0, log: '' }],
      'functions',
      { checkExits: { pre: 3 } }
    );
    // Every attempt fails to list, so nothing deploys and the job fails after the attempt budget.
    expect(status).toBe(1);
    expect(onlys).toEqual([]);
    expect(checks).toHaveLength(10);
  });

  it('warns instead of failing when the label check cannot list functions after a deploy', () => {
    const { status, onlys, checks, stdout } = runWithStubbedDeploys(
      [{ exit: 0, log: '' }],
      'functions',
      { checkExits: { post: 3 } }
    );
    expect(status).toBe(0);
    expect(onlys).toEqual(['functions']);
    expect(checks.filter((c) => c.startsWith('post'))).toHaveLength(4);
    expect(stdout).toContain('post-deploy label check did not run');
  });

  it('skips both checks when no functions deploy', () => {
    const { status, checks } = runWithStubbedDeploys(
      [{ exit: 0, log: '' }],
      'firestore:indexes,storage'
    );
    expect(status).toBe(0);
    expect(checks).toEqual([]);
  });
});

const hostingScript = resolve(
  repoRoot,
  '.github/scripts/hosting-deploy-with-retry.sh'
);

// Runs the hosting wrapper against a stub pnpm that replays scripted outcomes.
function runHosting(outcomes: { exit: number; log: string }[]) {
  const dir = mkdtempSync(join(tmpdir(), 'hosting-retry-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  outcomes.forEach((o, i) => {
    writeFileSync(join(dir, `log${i + 1}`), o.log);
    writeFileSync(join(dir, `exit${i + 1}`), String(o.exit));
  });
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub(
    'pnpm',
    [
      `n=$(( $(cat "${dir}/count" 2>/dev/null || echo 0) + 1 )); echo $n > "${dir}/count"`,
      `echo "$*" >> "${dir}/args"`,
      `cat "${dir}/log$n" 2>/dev/null; exit $(cat "${dir}/exit$n" 2>/dev/null || echo 0)`,
    ].join('\n')
  );
  stub('sleep', 'exit 0');
  const result = spawnSync('bash', [hostingScript, 'demo', '--force'], {
    cwd: dir,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` },
  });
  const args = readFileSync(join(dir, 'args'), 'utf-8').trim().split('\n');
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, deploys: args.length, args };
}

describe('hosting-deploy-with-retry.sh', () => {
  const blip = {
    exit: 2,
    log: 'Error: HTTP Error: 503, The service is currently unavailable.',
  };

  it('retries a transient error and passes extra args through', () => {
    const { status, deploys, args } = runHosting([
      blip,
      { exit: 0, log: 'Deploy complete!' },
    ]);
    expect(status).toBe(0);
    expect(deploys).toBe(2);
    expect(args[0]).toBe(
      'exec firebase deploy --only hosting --project demo --force'
    );
  });

  it('treats an unchanged bundle as success', () => {
    const { status, deploys } = runHosting([
      { exit: 1, log: 'Error: version abc is the current active version' },
    ]);
    expect(status).toBe(0);
    expect(deploys).toBe(1);
  });

  it('gives up after five attempts', () => {
    const { status, deploys } = runHosting(
      Array.from({ length: 6 }, () => blip)
    );
    expect(status).toBe(2);
    expect(deploys).toBe(5);
  });

  it('does not retry a real error', () => {
    const { status, deploys } = runHosting([
      {
        exit: 1,
        log: 'Error: HTTP Error: 403, The caller does not have permission',
      },
    ]);
    expect(status).toBe(1);
    expect(deploys).toBe(1);
  });
});
