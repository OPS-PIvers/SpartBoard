import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeBucket, createFakeDb } from './glMediaTestFakes';

const state = vi.hoisted(
  (): { db: unknown; bucket: unknown; admin: boolean; staff: boolean } => ({
    db: null,
    bucket: null,
    admin: false,
    staff: true,
  })
);

vi.mock('./districtStaff', () => ({
  isDistrictStaffToken: vi.fn(() => Promise.resolve(state.staff)),
}));

vi.mock('./glBuildingIndex', () => ({
  isRulesAdmin: vi.fn(() => Promise.resolve(state.admin)),
}));

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(() => state.db),
  storage: vi.fn(() => ({ bucket: vi.fn(() => state.bucket) })),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentDeleted: vi.fn((_opts: unknown, handler: unknown) => handler),
  onDocumentWritten: vi.fn((_opts: unknown, handler: unknown) => handler),
}));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: vi.fn((_opts: unknown, handler: unknown) => handler),
  HttpsError: class extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

import {
  readImagePaths,
  gcOrphanedSlidePaths,
  gcGuidedLearningMedia,
  gcBuildingGuidedLearningMedia,
  releaseGuidedLearningMediaV1,
} from './gcGuidedLearningMedia';

const P1 = 'users/t1/hotspot_images/1-a.webp';
const P2 = 'users/t1/hotspot_images/2-b.webp';
const url = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bkt/o/${encodeURIComponent(path)}?alt=media&token=t`;

let bucket: ReturnType<typeof createFakeBucket>;
function setup(docs: Record<string, Record<string, unknown>>) {
  state.db = createFakeDb(docs);
  state.admin = false;
  state.staff = true;
  bucket = createFakeBucket([]);
  state.bucket = bucket;
}

type Handler = (e: unknown) => Promise<unknown>;
const run = (fn: unknown, e: unknown) => (fn as Handler)(e);

beforeEach(() => setup({}));

describe('readImagePaths', () => {
  it('keeps unique non-empty string paths only', () => {
    expect(
      readImagePaths({ imagePaths: ['a', '', 'a', 3, null, 'b'] })
    ).toEqual(['a', 'b']);
    expect(readImagePaths({})).toEqual([]);
    expect(readImagePaths(undefined)).toEqual([]);
  });
});

describe('gcOrphanedSlidePaths', () => {
  it('deletes paths no remaining set references', async () => {
    expect(await gcOrphanedSlidePaths([P1, P2])).toEqual([P1, P2]);
    expect(bucket.deleted).toEqual([P1, P2]);
  });

  it('keeps a path a duplicate personal set still lists', async () => {
    setup({
      'users/t1/guided_learning/dup': { imagePaths: [P1], driveFileIds: [] },
    });
    expect(await gcOrphanedSlidePaths([P1, P2])).toEqual([P2]);
  });

  it('never deletes a file uploaded before GL uploads were marked', async () => {
    state.bucket = bucket = createFakeBucket([
      { name: P1, timeCreated: '', marked: false },
    ]);
    expect(await gcOrphanedSlidePaths([P1, P2])).toEqual([P2]);
    expect(bucket.deleted).toEqual([P2]);
  });

  it('skips the project-wide scan when no path is a deletable file', async () => {
    state.bucket = bucket = createFakeBucket([
      { name: P1, timeCreated: '', marked: false },
    ]);
    const db = state.db as { collection: (n: string) => unknown };
    const spy = vi.spyOn(db, 'collection');
    expect(await gcOrphanedSlidePaths([P1])).toEqual([]);
    expect(spy.mock.calls.map((c) => c[0])).not.toContain(
      'building_guided_learning'
    );
  });

  it('keeps every file of an owner with a set an older client saved', async () => {
    setup({
      'users/t1/guided_learning/old': { imagePaths: [] },
      'users/t2/guided_learning/new': { driveFileIds: [] },
    });
    const P3 = 'users/t2/hotspot_images/3-c.webp';
    expect(await gcOrphanedSlidePaths([P1, P3])).toEqual([P3]);
  });

  it('keeps a path a building or Help Center set shows, even unlisted', async () => {
    setup({
      'building_guided_learning/b1': {
        imageUrls: [],
        steps: [{ audioUrl: url(P1) }],
        helpCenter: true,
      },
    });
    expect(await gcOrphanedSlidePaths([P1])).toEqual([]);
  });

  it('keeps a path a published tour still shows after its set moved on', async () => {
    setup({
      'building_guided_learning_tours/b1': {
        set: { imageUrls: [url(P1)], steps: [] },
        publishedAt: 1,
      },
    });
    expect(await gcOrphanedSlidePaths([P1, P2])).toEqual([P2]);
  });

  it('keeps a path an assignment session or its period content uses', async () => {
    setup({
      'guided_learning_sessions/s1': { imageUrls: [url(P1)], publicSteps: [] },
      'guided_learning_sessions/s2': { stepsInContent: true, imageUrls: [] },
      'guided_learning_sessions/s2/content/steps': {
        publicSteps: [{ narration: { url: url(P2) } }],
      },
    });
    expect(await gcOrphanedSlidePaths([P1, P2])).toEqual([]);
  });

  it('keeps a path another set’s recent revision names on a set delete', async () => {
    setup({
      'users/t1/claude_revisions/r1': {
        itemId: 's2',
        createdAt: Date.now(),
        data: { steps: [{ audioStoragePath: P1 }] },
      },
    });
    expect(await gcOrphanedSlidePaths([P1])).toEqual([]);
  });

  it('ignores a revision past its 30 days', async () => {
    setup({
      'users/t1/claude_revisions/r1': {
        itemId: 's2',
        createdAt: Date.now() - 31 * 24 * 60 * 60 * 1000,
        data: { imagePaths: [P1] },
      },
    });
    expect(await gcOrphanedSlidePaths([P1])).toEqual([P1]);
  });

  it('keeps paths any of the owner’s recent revisions name on release', async () => {
    setup({
      'users/t1/claude_revisions/r1': {
        itemId: 's1',
        createdAt: Date.now(),
        data: { steps: [{ audioStoragePath: P1 }] },
      },
      'users/t1/claude_revisions/r2': {
        itemId: 's2',
        createdAt: Date.now(),
        data: { steps: [{ audioStoragePath: P2 }] },
      },
    });
    expect(
      await gcOrphanedSlidePaths([P1, P2], {
        ignorePersonal: { uid: 't1', setId: 's1' },
      })
    ).toEqual([]);
  });

  it('keeps a path a recent revision names when a building set is released', async () => {
    setup({
      'users/t1/claude_revisions/r1': {
        itemId: 'b1',
        createdAt: Date.now(),
        data: { steps: [{ audioStoragePath: P1 }] },
      },
    });
    expect(
      await gcOrphanedSlidePaths([P1], { ignoreBuildingSetId: 'b1' })
    ).toEqual([]);
  });

  it('keeps a path a sub-share bundle copied', async () => {
    setup({
      'shared_collections/sh1/keys/guidedLearning_x': {
        kind: 'guidedLearning',
        payload: { set: { imageUrls: [url(P1)] } },
      },
    });
    expect(await gcOrphanedSlidePaths([P1])).toEqual([]);
  });

  it('keeps a path an open tombstone holds, and releases it once its assignments close', async () => {
    const docs: Record<string, Record<string, unknown>> = {
      'users/t1/gl_media_tombstones/set1': {
        storagePaths: [P1],
        assignmentIds: ['a1', 'a2'],
      },
      'users/t1/guided_learning_assignments/a1': { status: 'archived' },
      'users/t1/guided_learning_assignments/a2': { status: 'active' },
    };
    setup(docs);
    expect(await gcOrphanedSlidePaths([P1])).toEqual([]);
    docs['users/t1/guided_learning_assignments/a2'] = { status: 'archived' };
    setup(docs);
    expect(await gcOrphanedSlidePaths([P1])).toEqual([P1]);
  });

  it('treats a tombstone with no readable assignments as holding', async () => {
    setup({ 'users/t1/gl_media_tombstones/set1': { storagePaths: [P1] } });
    expect(await gcOrphanedSlidePaths([P1])).toEqual([]);
  });

  it('ignores only the named set when the editor releases its own files', async () => {
    setup({
      'users/t1/guided_learning/own': { imagePaths: [P1], driveFileIds: [] },
      'building_guided_learning/b1': { imagePaths: [P2] },
    });
    expect(
      await gcOrphanedSlidePaths([P1, P2], {
        ignorePersonal: { uid: 't1', setId: 'own' },
      })
    ).toEqual([P1]);
  });
});

describe('set-delete triggers', () => {
  it('personal: deletes only the owner’s unreferenced uploads', async () => {
    setup({
      'users/t1/guided_learning/dup': { imagePaths: [P2], driveFileIds: [] },
    });
    await run(gcGuidedLearningMedia, {
      params: { uid: 't1', setId: 's' },
      data: {
        data: () => ({
          imagePaths: [P1, P2, 'users/other/hotspot_images/x.png', 'x/y'],
        }),
      },
    });
    expect(bucket.deleted).toEqual([P1]);
  });

  it('building: keeps files a duplicate building set shares', async () => {
    setup({ 'building_guided_learning/copy': { imagePaths: [P1] } });
    await run(gcBuildingGuidedLearningMedia, {
      params: { setId: 'orig' },
      data: { data: () => ({ imagePaths: [P1, P2] }) },
    });
    expect(bucket.deleted).toEqual([P2]);
  });
});

const t2Revision = {
  itemType: 'guided_learning',
  itemId: 'b1',
  createdAt: Date.now(),
  data: { steps: [{ audioStoragePath: P1 }] },
};

it('ignores another admin’s revision of a different kind of item in the all-revisions scan', async () => {
  setup({
    'users/t2/claude_revisions/r1': { ...t2Revision, itemType: 'board' },
  });
  await run(gcBuildingGuidedLearningMedia, {
    params: { setId: 'b1' },
    data: { data: () => ({ imagePaths: [P1] }) },
  });
  expect(bucket.deleted).toEqual([P1]);
});

it('building delete trigger keeps a file another admin’s revision names', async () => {
  setup({ 'users/t2/claude_revisions/r1': t2Revision });
  await run(gcBuildingGuidedLearningMedia, {
    params: { setId: 'b1' },
    data: { data: () => ({ imagePaths: [P1] }) },
  });
  expect(bucket.deleted).toEqual([]);
});

describe('releaseGuidedLearningMediaV1', () => {
  it('lets a teacher release their own files, never another user’s', async () => {
    setup({
      'users/t1/guided_learning/own': { imagePaths: [P1], driveFileIds: [] },
    });
    const res = await run(releaseGuidedLearningMediaV1, {
      auth: { uid: 't1', token: {} },
      data: {
        setId: 'own',
        paths: [P1, 'users/t2/hotspot_images/z.png'],
      },
    });
    expect(res).toEqual({ deleted: 1 });
    expect(bucket.deleted).toEqual([P1]);
  });

  it('refuses a building release from a non-admin', async () => {
    await expect(
      run(releaseGuidedLearningMediaV1, {
        auth: { uid: 't1', token: {} },
        data: { setId: 'b1', building: true, paths: [P1] },
      })
    ).rejects.toThrow('Admin access required.');
  });

  it('building release keeps a file another admin’s revision names', async () => {
    setup({ 'users/t2/claude_revisions/r1': t2Revision });
    state.admin = true;
    const res = await run(releaseGuidedLearningMediaV1, {
      auth: { uid: 'a1', token: {} },
      data: { setId: 'b1', building: true, paths: [P1] },
    });
    expect(res).toEqual({ deleted: 0 });
    expect(bucket.deleted).toEqual([]);
  });

  it('an admin’s personal release of another user’s file keeps it when that editor’s revision names it', async () => {
    setup({ 'users/t2/claude_revisions/r1': t2Revision });
    state.admin = true;
    const res = await run(releaseGuidedLearningMediaV1, {
      auth: { uid: 'a1', token: {} },
      data: { setId: 's1', paths: [P1] },
    });
    expect(res).toEqual({ deleted: 0 });
  });

  it('refuses a non-staff caller before any scan', async () => {
    setup({
      'users/s1/guided_learning/own': { imagePaths: [], driveFileIds: [] },
    });
    state.staff = false;
    await expect(
      run(releaseGuidedLearningMediaV1, {
        auth: { uid: 's1', token: {} },
        data: { setId: 'own', paths: ['users/s1/hotspot_images/x.png'] },
      })
    ).rejects.toThrow('Staff access required.');
    expect(bucket.deleted).toEqual([]);
  });

  it('requires sign-in', async () => {
    await expect(
      run(releaseGuidedLearningMediaV1, { data: { setId: 's', paths: [] } })
    ).rejects.toThrow('Sign in required.');
  });
});
