import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  live: undefined as Record<string, unknown> | undefined,
  sets: [] as Array<[string, unknown, unknown]>,
  deletes: [] as string[],
}));

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    arrayUnion: (x: string) => ({ op: 'union', x }),
    arrayRemove: (x: string) => ({ op: 'remove', x }),
  },
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_o: unknown, fn: unknown) => fn,
}));
vi.mock('./firebaseAdmin', () => {
  const docRef = (path: string) => ({
    get: () => Promise.resolve({ exists: !!h.live, data: () => h.live }),
    set: (d: unknown, o: unknown) => {
      h.sets.push([path, d, o]);
      return Promise.resolve();
    },
    delete: () => {
      h.deletes.push(path);
      return Promise.resolve();
    },
  });
  return {
    apps: [1],
    firestore: () => ({
      doc: docRef,
      collection: (c: string) => ({
        doc: (id: string) => docRef(`${c}/${id}`),
      }),
    }),
  };
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PRIVATE_CONFIG_KEYS,
  betaEmails,
  publicView,
  sameExceptBeta,
  sync,
} from './permissionMirrors';

describe('sync', () => {
  beforeEach(() => {
    h.sets = [];
    h.deletes = [];
  });

  it('mirrors the live doc, not the stale event, and recomputes grants', async () => {
    h.live = { featureId: 'x', enabled: false, betaUsers: ['A@b.org'] };
    await sync(
      'feature',
      'x',
      { betaUsers: ['a@b.org', 'gone@b.org'] },
      { enabled: true, betaUsers: ['a@b.org'] }
    );
    const mirror = h.sets.find(([p]) => p === 'feature_permissions_public/x');
    expect(mirror?.[1]).toEqual({
      featureId: 'x',
      enabled: false,
      betaUsers: [],
    });
    const grants = Object.fromEntries(
      h.sets
        .filter(([p]) => p.startsWith('beta_grants/'))
        .map(([p, d]) => [p, d])
    );
    expect(grants['beta_grants/a@b.org']).toEqual({
      features: { op: 'union', x: 'x' },
    });
    expect(grants['beta_grants/gone@b.org']).toEqual({
      features: { op: 'remove', x: 'x' },
    });
  });

  it('re-asserts the grant when an email is in both before and after', async () => {
    h.live = { betaUsers: ['a@b.org'] };
    await sync('global', 'g', { betaUsers: ['a@b.org'] }, h.live);
    expect(h.sets.find(([p]) => p === 'beta_grants/a@b.org')?.[1]).toEqual({
      global: { op: 'union', x: 'g' },
    });
  });

  it('deletes the mirror when the source is gone', async () => {
    h.live = undefined;
    await sync('feature', 'x', { betaUsers: ['a@b.org'] }, undefined);
    expect(h.deletes).toEqual(['feature_permissions_public/x']);
    expect(h.sets.find(([p]) => p === 'beta_grants/a@b.org')?.[1]).toEqual({
      features: { op: 'remove', x: 'x' },
    });
  });
});

describe('sync exclusions', () => {
  beforeEach(() => {
    h.sets = [];
    h.deletes = [];
  });

  it('strips the exclude list and tells each person only their own exclusion', async () => {
    h.live = {
      featureId: 'x',
      betaUsers: ['a@b.org'],
      excludedUsers: ['A@b.org', 'boss@b.org'],
    };
    await sync('global', 'x', { excludedUsers: ['gone@b.org'] }, h.live);
    const mirror = h.sets.find(([p]) => p === 'global_permissions_public/x');
    expect(mirror?.[1]).toEqual({ featureId: 'x', betaUsers: [] });
    const grants = Object.fromEntries(
      h.sets
        .filter(([p]) => p.startsWith('beta_grants/'))
        .map(([p, d]) => [p, d])
    );
    expect(grants['beta_grants/a@b.org']).toEqual({
      global: { op: 'union', x: 'x' },
      excludedGlobal: { op: 'union', x: 'x' },
    });
    expect(grants['beta_grants/boss@b.org']).toEqual({
      excludedGlobal: { op: 'union', x: 'x' },
    });
    expect(grants['beta_grants/gone@b.org']).toEqual({
      excludedGlobal: { op: 'remove', x: 'x' },
    });
  });
});

describe('permissionMirrors', () => {
  it('publicView drops every beta email but keeps config', () => {
    const v = publicView({
      featureId: 'x',
      betaUsers: ['a@b.org'],
      config: { k: 1 },
    });
    expect(v).toEqual({ featureId: 'x', betaUsers: [], config: { k: 1 } });
  });

  it('publicView keeps the Lunch Count submit address and Sheet ids off the mirror', () => {
    const src = {
      widgetType: 'lunchCount',
      enabled: true,
      accessLevel: 'public',
      betaUsers: ['a@b.org'],
      excludedUsers: ['c@d.org'],
      config: {
        submissionUrl: 'https://script.google.com/macros/s/abc/exec',
        schumannSheetId: 'sheet-s',
        intermediateSheetId: 'sheet-i',
        other: 'kept',
      },
    };
    const v = publicView(src, 'lunchCount');
    expect(v).toEqual({
      widgetType: 'lunchCount',
      enabled: true,
      accessLevel: 'public',
      betaUsers: [],
      config: { other: 'kept' },
    });
    expect(JSON.stringify(v)).not.toMatch(/script\.google|sheet-[si]/);
    expect(src.config.submissionUrl).toBe(
      'https://script.google.com/macros/s/abc/exec'
    );
  });

  it('publicView leaves the same keys alone on other docs', () => {
    expect(
      publicView({ config: { submissionUrl: 'https://x' } }, 'car-rider-pro')
    ).toEqual({ betaUsers: [], config: { submissionUrl: 'https://x' } });
    expect(publicView({ betaUsers: [] }, 'lunchCount')).toEqual({
      betaUsers: [],
    });
  });

  it('the deploy backfill strips the same private keys', () => {
    const src = readFileSync(
      join(__dirname, '../../scripts/backfill-permission-mirrors.mjs'),
      'utf8'
    );
    for (const [id, keys] of Object.entries(PRIVATE_CONFIG_KEYS))
      expect(src).toContain(`${id}: [${keys.map((k) => `'${k}'`).join(', ')}]`);
  });

  it('betaEmails lowercases, trims and dedupes, ignoring junk', () => {
    expect(
      betaEmails({ betaUsers: [' A@b.org', 'a@b.org', 3, '', 'c@d.org'] })
    ).toEqual(['a@b.org', 'c@d.org']);
    expect(betaEmails(undefined)).toEqual([]);
    expect(betaEmails({ betaUsers: 'nope' })).toEqual([]);
  });
});

describe('sync for Lunch Count', () => {
  beforeEach(() => {
    h.sets = [];
    h.deletes = [];
  });

  it('writes a public mirror without the submit address or Sheet ids', async () => {
    h.live = {
      widgetType: 'lunchCount',
      enabled: true,
      betaUsers: [],
      config: {
        submissionUrl: 'https://script.google.com/macros/s/abc/exec',
        schumannSheetId: 'sheet-s',
        intermediateSheetId: 'sheet-i',
      },
    };
    await sync('feature', 'lunchCount', undefined, h.live);
    const mirror = h.sets.find(
      ([p]) => p === 'feature_permissions_public/lunchCount'
    );
    expect(mirror?.[1]).toEqual({
      widgetType: 'lunchCount',
      enabled: true,
      betaUsers: [],
      config: {},
    });
  });
});

describe('sync after a Beta-list-only write', () => {
  beforeEach(() => {
    h.sets = [];
    h.deletes = [];
  });

  it('writes only the teacher who opted in, not everyone already listed', async () => {
    const before = {
      accessLevel: 'beta',
      userOptIn: true,
      betaUsers: ['a@b.org', 'c@b.org'],
    };
    const after = {
      userOptIn: true,
      accessLevel: 'beta',
      betaUsers: ['a@b.org', 'c@b.org', 'me@b.org'],
    };
    h.live = after;
    await sync('global', 'g', before, after);
    expect(
      h.sets.filter(([p]) => p.startsWith('beta_grants/')).map(([p]) => p)
    ).toEqual(['beta_grants/me@b.org']);
  });

  it('still re-asserts every grant when anything else changed', async () => {
    const before = { enabled: false, betaUsers: ['a@b.org'] };
    const after = { enabled: true, betaUsers: ['a@b.org'] };
    h.live = after;
    await sync('global', 'g', before, after);
    expect(h.sets.find(([p]) => p === 'beta_grants/a@b.org')).toBeTruthy();
  });

  it('sameExceptBeta ignores key order and needs both docs', () => {
    expect(
      sameExceptBeta(
        { a: 1, b: { y: 1, x: 2 } },
        { b: { x: 2, y: 1 }, a: 1, betaUsers: ['z'] }
      )
    ).toBe(true);
    expect(sameExceptBeta({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameExceptBeta(undefined, { a: 1 })).toBe(false);
  });
});
