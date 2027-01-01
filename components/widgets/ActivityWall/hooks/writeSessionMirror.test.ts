import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteField } from 'firebase/firestore';
import type { ActivityWallLibraryEntry } from '@/types';
import { normalizeActivityWallLibraryEntry } from '@/utils/activityWallNormalize';
import { writeSessionMirror } from './useActivityWallSession';

const { setDoc } = vi.hoisted(() => ({ setDoc: vi.fn() }));

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  setDoc,
}));
vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: null },
  functions: {},
}));

const colleague = { 'colleague-1': ['class-c'] };

const entry = (
  over: Partial<ActivityWallLibraryEntry>
): ActivityWallLibraryEntry => ({
  ...normalizeActivityWallLibraryEntry('wall-1', { title: 'Wall' }),
  ...over,
});

const mirrored = () =>
  setDoc.mock.calls[0]?.[1] as Partial<ActivityWallLibraryEntry>;

describe('writeSessionMirror', () => {
  beforeEach(() => {
    setDoc.mockReset().mockResolvedValue(undefined);
  });

  it('removes old fields that repeat the new ones from the session', async () => {
    await writeSessionMirror('owner', entry({}));
    expect(mirrored()).toMatchObject({
      mode: deleteField(),
      identificationMode: deleteField(),
    });
  });

  it('keeps an old PIN step on the session', async () => {
    await writeSessionMirror(
      'owner',
      entry({ showNames: true, identificationMode: 'name-pin' })
    );
    expect(mirrored().identificationMode).toBe('name-pin');
  });

  it("clears colleagues' classes from the session when class targeting is off", async () => {
    await writeSessionMirror(
      'owner',
      entry({ classIds: [], memberClassIds: colleague })
    );
    expect(mirrored().memberClassIds).toEqual({});
  });

  it("keeps colleagues' classes while the owner targets classes", async () => {
    await writeSessionMirror(
      'owner',
      entry({ classIds: ['class-a'], memberClassIds: colleague })
    );
    expect(mirrored().memberClassIds).toEqual(colleague);
  });
});
