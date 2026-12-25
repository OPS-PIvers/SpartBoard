// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiniAppItem } from '@/types';

const getDoc = vi.fn();
const addDoc = vi.fn();
const batchSet = vi.fn();
const commit = vi.fn();

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: (...a: unknown[]): unknown => getDoc(...a) as unknown,
  addDoc: (...a: unknown[]): unknown => addDoc(...a) as unknown,
  writeBatch: () => ({ set: batchSet, commit }),
}));

import { importSharedMiniApp, shareMiniApp } from './miniAppShare';

const snap = (data: unknown) => ({
  exists: () => data !== null,
  data: () => data,
});

const APP: MiniAppItem = {
  id: 'a1',
  title: 'Cells',
  html: '<p>x</p>',
  createdAt: 1,
  collectsResults: true,
  manifest: { questions: [{ id: 'q1', type: 'mc', prompt: 'P' }] },
};

beforeEach(() => {
  vi.clearAllMocks();
  addDoc.mockResolvedValue({ id: 'share-1' });
  commit.mockResolvedValue(undefined);
});

describe('shareMiniApp', () => {
  it('carries the answer key of a results app', async () => {
    getDoc.mockResolvedValue(snap({ questions: { q1: { correct: 'a' } } }));
    const url = await shareMiniApp('u1', APP);
    expect(getDoc).toHaveBeenCalledWith('users/u1/mini_app_keys/a1');
    expect(addDoc.mock.calls[0][1]).toMatchObject({
      title: 'Cells',
      collectsResults: true,
      answerKey: { questions: { q1: { correct: 'a' } } },
      originalAuthor: 'u1',
    });
    expect(url).toMatch(/\/share\/mini-app\/share-1$/);
  });

  it('refuses to share when the key cannot be read', async () => {
    getDoc.mockRejectedValue(new Error('offline'));
    await expect(shareMiniApp('u1', APP)).rejects.toThrow('offline');
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('skips the key read for an app without results', async () => {
    await shareMiniApp('u1', {
      ...APP,
      collectsResults: undefined,
      manifest: undefined,
    });
    expect(getDoc).not.toHaveBeenCalled();
    expect(addDoc.mock.calls[0][1]).not.toHaveProperty('answerKey');
  });
});

describe('importSharedMiniApp', () => {
  it('writes the key and the app in one batch', async () => {
    getDoc.mockResolvedValue(
      snap({
        title: 'Cells',
        html: '<p>x</p>',
        collectsResults: true,
        manifest: APP.manifest,
        answerKey: { questions: { q1: { correct: 'a' } } },
        originalAuthor: 'u0',
      })
    );
    const app = await importSharedMiniApp('u2', 's1');
    expect(batchSet).toHaveBeenCalledTimes(2);
    expect(batchSet.mock.calls[0]).toEqual([
      `users/u2/mini_app_keys/${app.id}`,
      { questions: { q1: { correct: 'a' } } },
    ]);
    expect(batchSet.mock.calls[1][0]).toBe(`users/u2/miniapps/${app.id}`);
    expect(app).toMatchObject({
      collectsResults: true,
      manifest: APP.manifest,
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('drops a malformed manifest and key', async () => {
    getDoc.mockResolvedValue(
      snap({
        title: 'Cells',
        html: '<p>x</p>',
        collectsResults: 'yes',
        manifest: { questions: 'x' },
        answerKey: { questions: 'x' },
      })
    );
    const app = await importSharedMiniApp('u2', 's1');
    expect(app).not.toHaveProperty('manifest');
    expect(app).not.toHaveProperty('collectsResults');
    expect(batchSet).toHaveBeenCalledTimes(1);
  });

  it('refuses a missing or incomplete share', async () => {
    getDoc.mockResolvedValue(snap(null));
    await expect(importSharedMiniApp('u2', 's1')).rejects.toThrow(
      'Shared mini app not found.'
    );
    getDoc.mockResolvedValue(snap({ title: 'Cells' }));
    await expect(importSharedMiniApp('u2', 's1')).rejects.toThrow(
      'Shared mini app is incomplete.'
    );
    expect(commit).not.toHaveBeenCalled();
  });
});
