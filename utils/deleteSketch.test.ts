import { beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, deleteObject, deleteDoc } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    deleteObject: vi.fn((r: { path: string }) => {
      calls.push(`picture:${r.path}`);
      return Promise.resolve();
    }),
    deleteDoc: vi.fn((d: { path: string }) => {
      calls.push(`doc:${d.path}`);
      return Promise.resolve();
    }),
  };
});

vi.mock('@/config/firebase', () => ({ db: {}, storage: {} }));
vi.mock('firebase/storage', () => ({
  ref: (_s: unknown, path: string) => ({ path }),
  deleteObject,
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, coll: string, id: string) => ({ path: `${coll}/${id}` }),
  deleteDoc,
}));
vi.mock('html-to-image', () => ({ toPng: vi.fn() }));
vi.mock('@/components/tours/snapshotFonts', () => ({
  snapshotFontEmbedCss: vi.fn(),
}));

import { deleteSketch } from './deleteSketch';

describe('deleteSketch', () => {
  beforeEach(() => {
    calls.length = 0;
    vi.clearAllMocks();
  });

  it('deletes the picture, then the Sketch', async () => {
    await deleteSketch('s1');
    expect(calls).toEqual([
      'picture:playground_sketches/s1/picture.png',
      'doc:playground_sketches/s1',
    ]);
  });

  it('still deletes a Sketch that never had a picture', async () => {
    deleteObject.mockRejectedValueOnce({ code: 'storage/object-not-found' });
    await deleteSketch('s2');
    expect(deleteDoc).toHaveBeenCalledTimes(1);
  });

  it('keeps the Sketch when the picture could not be deleted', async () => {
    deleteObject.mockRejectedValueOnce({ code: 'storage/unauthorized' });
    await expect(deleteSketch('s3')).rejects.toEqual({
      code: 'storage/unauthorized',
    });
    expect(deleteDoc).not.toHaveBeenCalled();
  });
});
