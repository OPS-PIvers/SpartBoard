import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityWallLibraryEntry } from '@/types';
import { useActivityWallSession } from './useActivityWallSession';
import { useLinkedBoardActivityWall } from './useLinkedBoardActivityWall';

const { mockOnSnapshot, sessionData } = vi.hoisted(
  (): {
    mockOnSnapshot: ReturnType<typeof vi.fn>;
    sessionData: { current: Record<string, unknown> };
  } => ({
    mockOnSnapshot: vi.fn(),
    sessionData: { current: {} },
  })
);

vi.mock('@/config/firebase', () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
}));

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  query: (base: string) => base,
  where: vi.fn(),
  onSnapshot: mockOnSnapshot,
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  deleteField: vi.fn(),
  writeBatch: vi.fn(),
  serverTimestamp: vi.fn(),
  arrayUnion: vi.fn(),
}));

const untypedLink = {
  docs: [
    {
      id: 'p1',
      data: () => ({
        content: 'https://example.com/a.png',
        submittedAt: 1,
        status: 'approved',
      }),
    },
  ],
};

const cases = [
  ['only the old mode', { mode: 'photo' }, 'photo'],
  ['only the layout', { layout: 'wall' }, 'photo'],
  ['layout wall over text mode', { layout: 'wall', mode: 'text' }, 'text'],
  [
    'photo mode over a word cloud',
    { layout: 'wordcloud', mode: 'photo' },
    'photo',
  ],
] as const;

describe('photo wall readers', () => {
  beforeEach(() => {
    mockOnSnapshot.mockReset();
    mockOnSnapshot.mockImplementation(
      (path: string, next: (snap: unknown) => void) => {
        if (path.includes('submissions')) next(untypedLink);
        else if (path.startsWith('activity_wall_sessions'))
          next({
            exists: () => true,
            data: () =>
              path.split('/').length === 2
                ? sessionData.current
                : { boardShareIds: ['share-1'] },
          });
        return () => undefined;
      }
    );
  });

  it.each(cases)(
    'types an untyped post on the board wall with %s',
    (_c, saved, type) => {
      const entry = {
        id: 'wall-1',
        title: '',
        prompt: '',
        allowLikes: false,
        ...saved,
      } as unknown as ActivityWallLibraryEntry;

      const { result } = renderHook(() =>
        useActivityWallSession('teacher-1', entry, vi.fn())
      );

      expect(result.current.submissions.map((post) => post.type)).toEqual([
        type,
      ]);
    }
  );

  it.each(cases)(
    'types an untyped post on a linked board wall with %s',
    (_c, saved, type) => {
      sessionData.current = { activityId: 'wall-1', ...saved };

      const { result } = renderHook(() =>
        useLinkedBoardActivityWall('teacher-1', 'wall-1', 'share-1')
      );

      expect(result.current.posts.map((post) => post.type)).toEqual([type]);
    }
  );
});
