import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import {
  blockingIssues,
  isTransientStatus,
  call,
  releaseAttempts,
} from '@/scripts/releaseFirestoreRules.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

function deployScript(): string {
  return readFileSync(
    resolve(repoRoot, '.github/scripts/firebase-deploy-with-retry.sh'),
    'utf-8'
  );
}

function deployCommands(): string[] {
  return deployScript()
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .filter((line) => !line.trimStart().startsWith('echo '))
    .filter((line) => line.includes('firebase deploy'));
}

describe('firestore.rules deploy path', () => {
  it('keeps firestore:rules out of every bundled firebase deploy', () => {
    const commands = deployCommands();
    expect(commands).toHaveLength(1);
    for (const command of commands) {
      expect(command).toContain('--only "$only"');
      expect(command).not.toMatch(/--only \S*(^|,)firestore(,|\s|$)/);
      expect(command).not.toContain('firestore:rules');
    }
  });

  it('defaults the deploy targets to everything except rules and refuses rules', () => {
    expect(deployScript()).toContain(
      'DEPLOY_ONLY="${FIREBASE_DEPLOY_ONLY-functions,firestore:indexes,storage}"'
    );
    for (const only of [
      'firestore',
      'firestore:rules',
      'functions,firestore',
    ]) {
      const result = spawnSync(
        'bash',
        [
          resolve(repoRoot, '.github/scripts/firebase-deploy-with-retry.sh'),
          'demo',
        ],
        { env: { ...process.env, FIREBASE_DEPLOY_ONLY: only } }
      );
      expect(result.status).toBe(2);
    }
  });

  it('releases the rules through the script instead', () => {
    expect(deployScript()).toContain(
      'node scripts/releaseFirestoreRules.mjs "$PROJECT_ID"'
    );
  });
});

describe('releaseFirestoreRules helpers', () => {
  it('blocks the release on compile errors but not on warnings', () => {
    const issues = [
      { severity: 'WARNING', description: 'Unused function: roleHasCap.' },
      { severity: 'ERROR', description: 'Unexpected token.' },
    ];
    expect(blockingIssues(issues)).toEqual([issues[1]]);
    expect(blockingIssues([issues[0]])).toEqual([]);
    expect(blockingIssues(undefined)).toEqual([]);
  });

  it('retries only the statuses the deploy wrapper treats as transient', () => {
    expect(isTransientStatus(429)).toBe(true);
    expect(isTransientStatus(503)).toBe(true);
    expect(isTransientStatus(400)).toBe(false);
    expect(isTransientStatus(409)).toBe(false);
    expect(isTransientStatus(403)).toBe(false);
  });
});

describe('releaseFirestoreRules call()', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(...outcomes: unknown[]) {
    const fetchMock = vi.fn(() => {
      const next = outcomes.shift();
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  function response(status: number, body: string) {
    return {
      ok: status >= 200 && status < 300,
      status,
      text: () => Promise.resolve(body),
    };
  }

  it('retries a fetch rejection and returns the eventual success', async () => {
    const fetchMock = stubFetch(
      Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
      response(200, '{"name":"projects/p/rulesets/abc"}')
    );
    await expect(
      call(
        'token',
        'POST',
        '/projects/p/rulesets',
        { source: {} },
        { baseDelayMs: 0 }
      )
    ).resolves.toEqual({ name: 'projects/p/rulesets/abc' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after maxAttempts and names the connection error', async () => {
    const fetchMock = stubFetch(
      new Error('socket hang up'),
      new Error('socket hang up')
    );
    await expect(
      call('token', 'GET', '/projects/p/releases', undefined, {
        baseDelayMs: 0,
        maxAttempts: 2,
      })
    ).rejects.toThrow('socket hang up');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 400 and surfaces its body', async () => {
    const fetchMock = stubFetch(
      response(400, '{"error":{"status":"INVALID_ARGUMENT"}}')
    );
    await expect(
      call(
        'token',
        'PATCH',
        '/projects/p/releases/cloud.firestore',
        {},
        {
          baseDelayMs: 0,
        }
      )
    ).rejects.toThrow('400 {"error":{"status":"INVALID_ARGUMENT"}}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a 429 so ruleset creation can hit the prune path', async () => {
    const fetchMock = stubFetch(
      response(429, 'quota'),
      response(200, '{"ok":true}')
    );
    await expect(
      call('token', 'POST', '/projects/p/rulesets', {}, { baseDelayMs: 0 })
    ).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('releaseFirestoreRules releaseAttempts()', () => {
  const attempts = releaseAttempts(
    'spartboard',
    'projects/spartboard/rulesets/abc'
  );

  it('points every shape at the cloud.firestore release', () => {
    expect(attempts.length).toBeGreaterThan(1);
    for (const attempt of attempts) {
      expect(attempt.path).toContain(
        '/projects/spartboard/releases/cloud.firestore'
      );
      expect(attempt.label).toBeTruthy();
      expect(JSON.stringify(attempt.body)).toContain(
        'projects/spartboard/rulesets/abc'
      );
    }
  });

  it('never puts the mask in the query string', () => {
    for (const attempt of attempts) {
      expect(attempt.path).not.toContain('updateMask=');
    }
  });

  it('covers a mask in the body and no mask at all', () => {
    const bodies = attempts.map((a) => JSON.stringify(a.body));
    expect(bodies.some((b) => b.includes('"updateMask"'))).toBe(true);
    expect(bodies.some((b) => !b.includes('updateMask'))).toBe(true);
  });
});
