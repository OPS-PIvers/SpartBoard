import { describe, expect, it, vi } from 'vitest';
import * as admin from '../firebaseAdmin';
import type { ToolContext } from './activity';
import { restoreGuidedLearningRevision, saveSet } from './glTools';

vi.mock('../districtScope', () => ({
  LOOKUP_FAILED: 'failed',
  teacherCaller: () => ({}),
  resolveCallerOrgId: () => Promise.resolve('orono'),
}));

type Data = Record<string, unknown>;

const PATH = 'building_guided_learning/set1';

function fakeDb() {
  const docs = new Map<string, Data>([
    ['admins/a@x.org', {}],
    [
      PATH,
      {
        id: 'set1',
        title: 'T',
        mode: 'structured',
        steps: [],
        imageUrls: ['https://x/before.png'],
        updatedAt: 1,
      },
    ],
  ]);
  let auto = 0;
  const ref = (path: string): Data => ({
    path,
    id: path.split('/').pop(),
    get: () =>
      Promise.resolve({
        exists: docs.has(path),
        updateTime: {},
        data: () => structuredClone(docs.get(path)),
        get: (k: string) => docs.get(path)?.[k],
      }),
  });
  const write = (path: string, patch: Data) => {
    const next = { ...(docs.get(path) ?? {}), ...patch };
    for (const [k, v] of Object.entries(next))
      if (
        v instanceof admin.firestore.FieldValue &&
        admin.firestore.FieldValue.delete().isEqual(v)
      )
        delete next[k];
    docs.set(path, next);
  };
  const db = {
    doc: ref,
    collection: (path: string) => ({
      doc: (id?: string) => ref(`${path}/${id ?? `auto${(auto += 1)}`}`),
    }),
    runTransaction: (fn: (tx: Data) => Promise<unknown>) =>
      fn({
        get: (r: { get: () => unknown }) => r.get(),
        set: (r: { path: string }, d: Data) => write(r.path, d),
      }),
    batch: () => ({
      set: (r: { path: string }, d: Data) => write(r.path, d),
      update: (r: { path: string }, d: Data) => write(r.path, d),
      commit: () => Promise.resolve(),
    }),
  };
  return { docs, db };
}

async function editThenRestore(teacherChange?: (set: Data) => void) {
  const { docs, db } = fakeDb();
  const ctx = {
    db,
    uid: 'u1',
    email: 'a@x.org',
    grantId: 'g',
  } as unknown as ToolContext;
  const set = docs.get(PATH) as never;
  const loaded = {
    set,
    source: 'building' as const,
    driveFileId: null,
    updateTime: {},
  } as unknown as Parameters<typeof saveSet>[1];
  await saveSet(
    ctx,
    loaded,
    {
      ...(set as Data),
      description: 'Added',
      welcomeMessage: 'Hello',
      welcomeEnabled: true,
      imageUrls: ['https://x/after.png'],
    } as never,
    'update'
  );
  const [, data] = [...docs.entries()].find(([k]) =>
    k.includes('/claude_revisions/')
  ) as [string, Data];
  teacherChange?.(docs.get(PATH) as Data);
  const restore = () =>
    restoreGuidedLearningRevision(ctx, {
      get: (k: string) => data[k],
    } as unknown as admin.firestore.DocumentSnapshot);
  return { docs, restore };
}

describe('restoring a Guided Learning version', () => {
  it('removes added text and puts a swapped slide back', async () => {
    const { docs, restore } = await editThenRestore();
    await restore();
    const restored = docs.get(PATH) as Data;
    expect(restored).not.toHaveProperty('description');
    expect(restored).not.toHaveProperty('welcomeMessage');
    expect(restored).not.toHaveProperty('welcomeEnabled');
    expect(restored.imageUrls).toEqual(['https://x/before.png']);
  });

  it('refuses rather than dropping slides added since the edit', async () => {
    const added = ['https://x/after.png', 'https://x/teacher.png'];
    const { docs, restore } = await editThenRestore((set) => {
      set.imageUrls = added;
    });
    await expect(restore()).rejects.toThrow("The set's slides changed");
    expect((docs.get(PATH) as Data).imageUrls).toEqual(added);
  });
});
