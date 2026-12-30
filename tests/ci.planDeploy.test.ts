import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const script = resolve(repoRoot, '.github/scripts/plan-deploy.sh');

function plan(
  branch: string,
  files: string[],
  {
    containsDevPaul = true,
    full = false,
    otherDeployedLast = false,
    oldIndex = undefined as string | undefined,
    codebase = '',
    oldFeatureMissingDoc = undefined as string | undefined,
    oldCodebases = undefined as string | undefined,
    mayWait = undefined as boolean | undefined,
    functionsBase = 'abc',
    functionsFiles = files,
  } = {}
): Record<string, string> {
  const dir = mkdtempSync(join(tmpdir(), 'plan-deploy-'));
  const out = join(dir, 'out');
  const oldIndexFile = join(dir, 'old-index.ts');
  if (oldIndex !== undefined) writeFileSync(oldIndexFile, oldIndex);
  const oldFlagsFile = join(dir, 'old-feature-missing-doc.ts');
  if (oldFeatureMissingDoc !== undefined)
    writeFileSync(oldFlagsFile, oldFeatureMissingDoc);
  const oldCodebasesFile = join(dir, 'old-codebases.json');
  if (oldCodebases !== undefined) writeFileSync(oldCodebasesFile, oldCodebases);
  try {
    const result = spawnSync('bash', [script, branch, 'abc', String(full)], {
      env: {
        ...process.env,
        GITHUB_OUTPUT: out,
        CHANGED_FILES: files.join('\n'),
        CONTAINS_DEV_PAUL: String(containsDevPaul),
        OTHER_BRANCH_DEPLOYED_LAST: String(otherDeployedLast),
        OLD_INDEX_FILE: oldIndex === undefined ? '' : oldIndexFile,
        CODEBASE: codebase,
        OLD_FEATURE_MISSING_DOC_FILE:
          oldFeatureMissingDoc === undefined ? '' : oldFlagsFile,
        OLD_CODEBASES_FILE: oldCodebases === undefined ? '' : oldCodebasesFile,
        ...(mayWait === undefined
          ? {}
          : {
              MAY_WAIT: String(mayWait),
              FUNCTIONS_BASE: functionsBase,
              FUNCTIONS_CHANGED_FILES: functionsFiles.join('\n'),
            }),
      },
    });
    expect(result.status).toBe(0);
    return Object.fromEntries(
      readFileSync(out, 'utf-8')
        .trim()
        .split('\n')
        .map((line) => line.split('=') as [string, string])
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('plan-deploy.sh', () => {
  it('gives each developer their own hosting site', () => {
    expect(plan('dev-paul', []).site_suffix).toBe('dev');
    expect(plan('dev-bailey', []).site_suffix).toBe('dev-bailey');
    expect(plan('dev-someone', []).site_suffix).toBe('');
  });

  it('skips the backend for frontend-only and test-only changes', () => {
    expect(plan('dev-paul', ['components/a.tsx', 'docs/b.md']).backend).toBe(
      'false'
    );
    expect(plan('dev-paul', ['functions/src/a.test.ts']).backend).toBe('false');
  });

  it('deploys only the backend targets that changed', () => {
    const p = plan('dev-paul', ['functions/src/a.ts', 'storage.rules']);
    expect(p).toMatchObject({
      backend: 'true',
      deploy_only: 'functions,storage',
      release_rules: 'false',
    });
    expect(plan('dev-paul', ['firestore.rules'])).toMatchObject({
      backend: 'true',
      deploy_only: '',
      release_rules: 'true',
    });
    expect(plan('dev-paul', ['scripts/minifyRules.mjs'])).toMatchObject({
      backend: 'true',
      release_rules: 'true',
    });
  });

  it('redeploys rules, indexes and Storage on dev-paul after another branch deployed last', () => {
    expect(
      plan('dev-paul', ['components/a.tsx'], { otherDeployedLast: true })
    ).toMatchObject({
      backend: 'true',
      deploy_only: 'firestore:indexes,storage',
      release_rules: 'true',
      indexes: 'true',
    });
    expect(
      plan('dev-bailey', ['components/a.tsx'], { otherDeployedLast: true })
        .backend
    ).toBe('false');
    expect(
      plan('main', ['components/a.tsx'], { otherDeployedLast: true })
    ).toMatchObject({ backend: 'false', release_rules: 'false' });
    expect(plan('dev-paul', ['components/a.tsx']).backend).toBe('false');
  });

  it('never deploys the backend from a branch behind dev-paul', () => {
    const files = ['functions/src/a.ts'];
    expect(plan('dev-bailey', files, { containsDevPaul: false }).backend).toBe(
      'false'
    );
    expect(plan('dev-bailey', files).backend).toBe('true');
  });

  it('plans prod from the previous main commit without the dev-paul guard', () => {
    expect(
      plan('main', ['functions/src/a.ts'], { containsDevPaul: false })
    ).toMatchObject({ backend: 'true', deploy_only: 'functions' });
    expect(plan('main', ['components/a.tsx']).backend).toBe('false');
  });

  it('names only the affected functions on dev-paul', () => {
    expect(
      plan('dev-paul', ['functions/src/linkPreview.ts', 'storage.rules'])
    ).toMatchObject({
      backend: 'true',
      deploy_only: 'functions:content:fetchLinkPreview,storage',
    });
  });

  it('names just the new export when index.ts only added one', () => {
    const index = readFileSync(
      join(repoRoot, 'functions/src/index.ts'),
      'utf-8'
    );
    const oldIndex = index.replace(/^.*\bfetchLinkPreview\b.*$/m, '');
    expect(oldIndex).not.toBe(index);
    expect(
      plan('main', ['functions/src/index.ts'], { oldIndex }).deploy_only
    ).toBe('functions:content:fetchLinkPreview');
  });

  it('passes the deployed featureMissingDoc.ts, so a list reorder deploys no function', () => {
    const flags = readFileSync(
      join(repoRoot, 'functions/src/featureMissingDoc.ts'),
      'utf-8'
    );
    const reordered = flags.replace(
      /(ADMIN_PREVIEW_FEATURES[^=]*=\s*\[\n)(\s*'[^']+',\n)(\s*'[^']+',\n)/,
      '$1$3$2'
    );
    expect(reordered).not.toBe(flags);
    expect(
      plan('main', ['functions/src/featureMissingDoc.ts'], {
        oldFeatureMissingDoc: reordered,
      })
    ).toMatchObject({ functions: 'false' });
  });

  it('deploys every function from other dev branches, which diff against dev-paul', () => {
    expect(
      plan('dev-bailey', ['functions/src/linkPreview.ts']).deploy_only
    ).toBe('functions');
  });

  it('skips functions when the changed code reaches none of them', () => {
    expect(
      plan('dev-paul', ['functions/src/testing/stubFirestore.ts'])
    ).toMatchObject({ backend: 'false', deploy_only: '' });
  });

  it('deploys only the affected functions on main, like dev-paul', () => {
    expect(plan('main', ['functions/src/linkPreview.ts']).deploy_only).toMatch(
      /^functions:/
    );
    expect(plan('main', ['functions/src/index.ts']).deploy_only).toBe(
      'functions'
    );
  });

  it('says whether functions are planned, apart from the target list', () => {
    expect(plan('main', ['functions/src/linkPreview.ts']).functions).toBe(
      'true'
    );
    expect(plan('main', ['firestore.rules']).functions).toBe('false');
  });

  it('redeploys every prod target when a deploy script or the narrowing changes', () => {
    for (const script of [
      '.github/scripts/affected-functions.mjs',
      '.github/scripts/function-targets.mjs',
      '.github/scripts/firebase-deploy-with-retry.sh',
      '.github/scripts/codebases.mjs',
      '.github/scripts/function-delete-check.mjs',
    ]) {
      expect(plan('main', [script]).deploy_only).toBe(
        'functions,firestore:indexes,storage'
      );
    }
  });

  it('deploys every function on dev when the change could reach them all', () => {
    expect(plan('dev-paul', ['functions/src/index.ts']).deploy_only).toBe(
      'functions'
    );
    expect(
      plan('dev-paul', ['firebase.json', 'functions/src/linkPreview.ts'])
        .deploy_only
    ).toBe('functions');
    expect(
      plan('dev-paul', ['.github/scripts/affected-functions.mjs']).deploy_only
    ).toBe('functions,firestore:indexes,storage');
  });

  it('deploys every target on a full-backend dispatch', () => {
    expect(plan('dev-paul', [], { full: true })).toMatchObject({
      backend: 'true',
      deploy_only: 'functions,firestore:indexes,storage',
      release_rules: 'true',
    });
  });

  it('deploys every codebase together when the manifest or firebase.json changes', () => {
    for (const file of ['functions/codebases.json', 'firebase.json']) {
      expect(
        plan('dev-paul', [file, 'functions/src/linkPreview.ts']).deploy_only
      ).toBe('functions');
      expect(plan('main', [file]).deploy_only).toBe('functions');
    }
  });

  it('deploys one whole codebase on a codebase dispatch', () => {
    expect(
      plan('dev-paul', ['components/a.tsx'], { codebase: 'default' })
    ).toMatchObject({
      backend: 'true',
      functions: 'true',
      deploy_only: 'functions:default',
    });
    expect(
      plan('main', ['storage.rules'], { codebase: 'default' }).deploy_only
    ).toBe('functions:default,storage');
    expect(
      plan('dev-paul', ['functions/src/linkPreview.ts'], {
        codebase: 'default',
      }).deploy_only
    ).toBe('functions:default,functions:content:fetchLinkPreview');
    expect(
      plan('dev-paul', ['functions/src/index.ts'], { codebase: 'default' })
        .deploy_only
    ).toBe('functions');
    expect(
      plan('dev-paul', [], { codebase: 'default', full: true }).deploy_only
    ).toBe('functions,firestore:indexes,storage');
  });

  it('refuses a codebase firebase.json does not deploy', () => {
    const injected = spawnSync('bash', [script, 'dev-paul', 'abc', 'false'], {
      env: {
        ...process.env,
        GITHUB_OUTPUT: '/dev/null',
        CHANGED_FILES: '',
        CODEBASE: 'default\nbackend=true',
      },
    });
    expect(injected.status).toBe(1);
    const result = spawnSync('bash', [script, 'dev-paul', 'abc', 'false'], {
      env: {
        ...process.env,
        GITHUB_OUTPUT: '/dev/null',
        CHANGED_FILES: '',
        CODEBASE: 'nope',
      },
      encoding: 'utf-8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("no functions codebase named 'nope'");
  });

  describe('when shared function changes may wait', () => {
    const index = readFileSync(
      join(repoRoot, 'functions/src/index.ts'),
      'utf-8'
    );
    const codebases = readFileSync(
      join(repoRoot, 'functions/codebases.json'),
      'utf-8'
    );
    const wait = { mayWait: true, oldIndex: index };
    const SHARED = 'functions/src/safeLog.ts';

    it('deploys a small change at once and leaves nothing waiting', () => {
      expect(
        plan('dev-paul', ['functions/src/linkPreview.ts'], wait)
      ).toMatchObject({
        deploy_only: 'functions:content:fetchLinkPreview',
        functions_wait: 'false',
      });
    });

    it('leaves functions reached only through shared code waiting', () => {
      expect(plan('dev-paul', [SHARED], wait)).toMatchObject({
        backend: 'false',
        deploy_only: '',
        functions_wait: 'true',
      });
    });

    it('deploys the function a push changes itself, even beside a shared change', () => {
      expect(
        plan('dev-paul', [SHARED, 'functions/src/linkPreview.ts'], wait)
      ).toMatchObject({
        deploy_only: 'functions:content:fetchLinkPreview',
        functions_wait: 'true',
      });
    });

    it('releases changed rules at once while functions wait', () => {
      expect(plan('dev-paul', [SHARED, 'firestore.rules'], wait)).toMatchObject(
        {
          backend: 'true',
          release_rules: 'true',
          functions_wait: 'true',
        }
      );
    });

    it('still says functions are waiting after a later push without any', () => {
      const later = { ...wait, functionsBase: 'older' };
      expect(plan('dev-paul', ['components/a.tsx'], later)).toMatchObject({
        backend: 'false',
        functions_wait: 'true',
      });
    });

    it('deploys everything changed since the last full deploy when nothing may wait', () => {
      const night = plan('dev-paul', [], {
        mayWait: false,
        oldIndex: index,
        functionsBase: 'older',
        functionsFiles: ['functions/src/linkPreview.ts', 'components/a.tsx'],
      });
      expect(night).toMatchObject({
        backend: 'true',
        deploy_only: 'functions:content:fetchLinkPreview',
        functions_wait: 'false',
      });
    });

    it('deploys every function when the last full deploy is unknown', () => {
      expect(
        plan('dev-paul', ['components/a.tsx'], {
          mayWait: false,
          functionsBase: '',
          functionsFiles: ['__ALL__'],
        })
      ).toMatchObject({ deploy_only: 'functions', functions_wait: 'false' });
    });

    it.each([true, false])(
      'deploys just a new function when the codebase list only gained it (may wait: %s)',
      (mayWait) => {
        const oldCodebases = codebases.replace(/\s*"fetchLinkPreview",/, '');
        expect(oldCodebases).not.toBe(codebases);
        const files = ['functions/src/index.ts', 'functions/codebases.json'];
        expect(
          plan('dev-paul', files, {
            mayWait,
            oldIndex: index.replace(/^.*\bfetchLinkPreview\b.*$/m, ''),
            oldCodebases,
          })
        ).toMatchObject({
          deploy_only: 'functions:content:fetchLinkPreview',
          functions_wait: 'false',
        });
      }
    );

    it('deploys every codebase together when a function moved between them', () => {
      expect(
        plan('dev-paul', ['functions/codebases.json'], {
          ...wait,
          oldCodebases: codebases.replace(/\s*"fetchLinkPreview",/, ''),
        })
      ).toMatchObject({ deploy_only: 'functions', functions_wait: 'false' });
    });

    it('never lets functions wait on main or another dev branch', () => {
      for (const branch of ['main', 'dev-bailey'])
        expect(plan(branch, [SHARED], wait)).toMatchObject({
          functions: 'true',
          functions_wait: 'false',
        });
    });
  });
});
