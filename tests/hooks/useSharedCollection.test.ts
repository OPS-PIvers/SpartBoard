import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

vi.mock('firebase/firestore', () => {
  const docs = new Map<string, unknown>();
  const deletedPaths: string[] = [];
  let nextGetDocError: unknown = null;
  let nextGetDocsError: unknown = null;

  return {
    doc: vi.fn((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    })),
    collection: vi.fn((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    })),
    getDoc: vi.fn((ref: { path: string }) => {
      if (nextGetDocError !== null) {
        const err = nextGetDocError;
        nextGetDocError = null;
        // Firestore SDK rejections are not necessarily Error instances
        // (e.g. `{ code: 'permission-denied' }`). The hook reads `.code`
        // off `unknown`, so the test must be able to reject with the
        // same shape — disable the lint rule that requires Error here.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return Promise.reject(err);
      }
      return Promise.resolve({
        exists: () => docs.has(ref.path),
        data: () => docs.get(ref.path),
      });
    }),
    getDocs: vi.fn((ref: { path: string }) => {
      if (nextGetDocsError !== null) {
        const err = nextGetDocsError;
        nextGetDocsError = null;
        // See getDoc above.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return Promise.reject(err);
      }
      return Promise.resolve({
        docs: Array.from(docs.entries())
          .filter(([path]) => path.startsWith(`${ref.path}/`))
          .map(([path, data]) => ({
            id: path.split('/').at(-1) ?? '',
            data: () => data,
          })),
      });
    }),
    deleteDoc: vi.fn((ref: { path: string }) => {
      deletedPaths.push(ref.path);
      docs.delete(ref.path);
      return Promise.resolve(undefined);
    }),
    query: vi.fn((ref: unknown) => ref),
    where: vi.fn(() => ({})),
    writeBatch: vi.fn(() => {
      const staged: Array<[string, unknown, 'set' | 'update' | 'delete']> = [];
      return {
        set: vi.fn((ref: { path: string }, data: unknown) => {
          staged.push([ref.path, data, 'set']);
        }),
        update: vi.fn((ref: { path: string }, data: unknown) => {
          staged.push([ref.path, data, 'update']);
        }),
        delete: vi.fn((ref: { path: string }) => {
          staged.push([ref.path, null, 'delete']);
        }),
        commit: vi.fn(() => {
          for (const [p, d, op] of staged) {
            if (op === 'delete') {
              deletedPaths.push(p);
              docs.delete(p);
            } else if (op === 'update') {
              docs.set(p, {
                ...(docs.get(p) as Record<string, unknown> | undefined),
                ...(d as Record<string, unknown>),
              });
            } else {
              docs.set(p, d);
            }
          }
          return Promise.resolve(undefined);
        }),
      };
    }),
    Timestamp: { now: () => ({ toMillis: () => 1000 }) },
    __testHelpers: {
      docs,
      deletedPaths,
      reset: () => {
        docs.clear();
        deletedPaths.length = 0;
        nextGetDocError = null;
        nextGetDocsError = null;
      },
      failNextGetDoc: (err: unknown) => {
        nextGetDocError = err;
      },
      failNextGetDocs: (err: unknown) => {
        nextGetDocsError = err;
      },
    },
  };
});

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
  auth: {
    currentUser: { getIdTokenResult: () => Promise.resolve({ claims: {} }) },
  },
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const ensureGoogleScopeMock = vi.fn().mockResolvedValue(null);
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    ensureGoogleScope: ensureGoogleScopeMock,
    googleAccessToken: 'drive-token',
    user: { uid: 'host-uid' },
  }),
}));
const loadQuizMock = vi.fn();
const saveQuizMock = vi.fn();
vi.mock('@/utils/quizDriveService', () => ({
  QuizDriveService: class {
    loadQuiz = loadQuizMock;
    saveQuiz = saveQuizMock;
  },
}));
const loadSetMock = vi.fn();
vi.mock('@/utils/guidedLearningDriveService', () => ({
  GuidedLearningDriveService: class {
    loadSet = loadSetMock;
  },
}));
const getEventsMock = vi.fn().mockResolvedValue([]);
vi.mock('@/utils/googleCalendarService', () => ({
  GoogleCalendarService: class {
    getEvents = getEventsMock;
  },
}));

import { useSharedCollection } from '@/hooks/useSharedCollection';
import type { SubShareNamesFile } from '@/utils/subShareNames';
import type { Collection, Dashboard } from '@/types';

type FirestoreMockHelpers = {
  docs: Map<string, unknown>;
  deletedPaths: string[];
  reset: () => void;
  failNextGetDoc: (err: unknown) => void;
  failNextGetDocs: (err: unknown) => void;
};

const getHelpers = async (): Promise<FirestoreMockHelpers> => {
  const mod = (await vi.importMock('firebase/firestore')) as {
    __testHelpers: FirestoreMockHelpers;
  };
  return mod.__testHelpers;
};

const dashboard = (id: string): Dashboard => ({
  id,
  name: `Board ${id}`,
  background: 'bg-slate-800',
  widgets: [],
  createdAt: 0,
  collectionId: 'src-collection',
});

const dashboardWithNames = (id: string): Dashboard => ({
  ...dashboard(id),
  widgets: [
    {
      id: 'w1',
      type: 'random',
      position: { x: 0, y: 0 },
      config: {
        firstNames: 'Alice\nBob',
        lastNames: 'Smith\nJones',
        lastResult: { picked: 'Alice Smith' },
        mode: 'pick',
      },
    },
  ] as unknown as Dashboard['widgets'],
});

const sourceCollection = (): Collection => ({
  id: 'src-collection',
  name: 'Source',
  parentCollectionId: null,
  order: 0,
  createdAt: 0,
  color: '#ad2122',
});

describe('useSharedCollection', () => {
  beforeEach(async () => {
    const helpers = await getHelpers();
    helpers.reset();
  });

  it('shareCollection writes parent + N boards and returns a shareId', async () => {
    const { result } = renderHook(() => useSharedCollection());
    const shareId = await result.current.shareCollection({
      collection: sourceCollection(),
      boards: [dashboard('b1'), dashboard('b2')],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
    });
    expect(shareId).toMatch(/^[0-9a-f-]{36}$/);
    const helpers = await getHelpers();
    const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
      boardIds: string[];
      intendedMode: string;
    };
    expect(parent.boardIds).toEqual(['b1', 'b2']);
    expect(parent.intendedMode).toBe('copy');
    expect(parent).toMatchObject({ orgId: 'orono' });
    expect(helpers.docs.has(`shared_collections/${shareId}/boards/b1`)).toBe(
      true
    );
    expect(helpers.docs.has(`shared_collections/${shareId}/boards/b2`)).toBe(
      true
    );
  });

  it('shareSubstituteCollection sets intendedMode=substitute + expiresAt', async () => {
    const { result } = renderHook(() => useSharedCollection());
    const shareId = await result.current.shareSubstituteCollection({
      collection: sourceCollection(),
      boards: [dashboard('b1')],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      collectionId: 'src-collection',
      sourceId: 'src-collection',
      expiresAt: 9999999999999,
      buildingId: 'middle-school',
      ...tree(),
    });
    const helpers = await getHelpers();
    const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
      intendedMode: string;
      expiresAt: number;
      buildingId: string;
    };
    expect(parent.intendedMode).toBe('substitute');
    expect(parent.expiresAt).toBe(9999999999999);
    expect(parent.buildingId).toBe('middle-school');
    expect(parent).toMatchObject({ orgId: 'orono' });
  });

  it('splits a folder share so no batch passes the request limit', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('users/host-uid/miniapps/large', {
      html: 'x'.repeat(850_000),
    });
    const fsMod = (await vi.importMock('firebase/firestore')) as {
      writeBatch: ReturnType<typeof vi.fn>;
    };
    const real = fsMod.writeBatch.getMockImplementation() as () => {
      set: (ref: unknown, data: unknown) => void;
      commit: () => Promise<void>;
    };
    const requestBytes: number[] = [];
    fsMod.writeBatch.mockImplementation(() => {
      const batch = real();
      let bytes = 0;
      return {
        ...batch,
        set: (ref: unknown, data: unknown) => {
          bytes += JSON.stringify(data).length;
          batch.set(ref, data);
        },
        commit: () => {
          requestBytes.push(bytes);
          return bytes > 10 * 1024 * 1024
            ? Promise.reject(new Error('request too large'))
            : batch.commit();
        },
      };
    });
    const boards = Array.from({ length: 14 }, (_, index) => ({
      ...dashboard(`big${index.toString()}`),
      widgets: [
        {
          id: `w${index.toString()}`,
          type: 'miniApp',
          config: { activeApp: { id: 'large', title: 'A', html: '' } },
        },
      ] as unknown as Dashboard['widgets'],
    }));

    const onMiniAppsTooLarge = vi.fn();
    try {
      const { result } = renderHook(() => useSharedCollection());
      const shareId = await result.current.shareCollection({
        collection: sourceCollection(),
        boards,
        hostUid: 'host-uid',
        hostDisplayName: 'Mr. Teacher',
        onMiniAppsTooLarge,
      });
      for (const { id } of boards) {
        expect(
          helpers.docs.has(`shared_collections/${shareId}/boards/${id}`)
        ).toBe(true);
      }
    } finally {
      fsMod.writeBatch.mockImplementation(real);
    }
    expect(requestBytes.length).toBeGreaterThan(2);
    expect(onMiniAppsTooLarge).not.toHaveBeenCalled();
  });

  it('reports Mini Apps too large for a shared folder once', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('users/host-uid/miniapps/huge', {
      html: 'x'.repeat(1_000_000),
    });
    const big = (id: string) => ({
      ...dashboard(id),
      widgets: [
        {
          id: `${id}-w`,
          type: 'miniApp',
          config: { activeApp: { id: 'huge', title: 'A', html: '' } },
        },
      ] as unknown as Dashboard['widgets'],
    });
    const onMiniAppsTooLarge = vi.fn();
    const { result } = renderHook(() => useSharedCollection());
    await result.current.shareCollection({
      collection: sourceCollection(),
      boards: [big('b1'), big('b2')],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      onMiniAppsTooLarge,
    });
    expect(onMiniAppsTooLarge).toHaveBeenCalledTimes(1);
  });

  it('writes the full Mini App html into shared boards', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('users/host-uid/miniapps/app1', { html: '<p>full</p>' });
    const slim = {
      ...dashboard('b1'),
      widgets: [
        {
          id: 'w1',
          type: 'miniApp',
          position: { x: 0, y: 0 },
          config: { activeApp: { id: 'app1', title: 'A', html: '' } },
        },
      ] as unknown as Dashboard['widgets'],
    };
    const { result } = renderHook(() => useSharedCollection());
    const copyId = await result.current.shareCollection({
      collection: sourceCollection(),
      boards: [slim],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
    });
    const subId = await result.current.shareSubstituteCollection({
      collection: sourceCollection(),
      boards: [slim],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      collectionId: 'src-collection',
      sourceId: 'src-collection',
      expiresAt: 9999999999999,
      buildingId: 'middle-school',
      ...tree(),
    });
    for (const id of [copyId, subId]) {
      const written = helpers.docs.get(
        `shared_collections/${id}/boards/b1`
      ) as {
        dashboard: {
          widgets: { config: { activeApp: { html: string } } }[];
        };
      };
      expect(written.dashboard.widgets[0].config.activeApp.html).toBe(
        '<p>full</p>'
      );
    }
  });

  it('scrubs student names from shared board snapshots', async () => {
    const { result } = renderHook(() => useSharedCollection());
    const boards = [dashboardWithNames('b1')];
    const copyId = await result.current.shareCollection({
      collection: sourceCollection(),
      boards,
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
    });
    const subId = await result.current.shareSubstituteCollection({
      collection: sourceCollection(),
      boards,
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      collectionId: 'src-collection',
      sourceId: 'src-collection',
      expiresAt: 9999999999999,
      buildingId: 'middle-school',
      ...tree(),
    });

    const helpers = await getHelpers();
    for (const shareId of [copyId, subId]) {
      const written = helpers.docs.get(
        `shared_collections/${shareId}/boards/b1`
      ) as { dashboard: Dashboard };
      const config = written.dashboard.widgets[0].config as Record<
        string,
        unknown
      >;
      expect(config.firstNames).toBeUndefined();
      expect(config.lastNames).toBeUndefined();
      expect(config.lastResult).toBeUndefined();
      expect(config.mode).toBe('pick');
    }
    expect(
      (boards[0].widgets[0].config as Record<string, unknown>).firstNames
    ).toBe('Alice\nBob');
  });

  it('shareCollection cleans up the parent doc when a board batch fails', async () => {
    const helpers = await getHelpers();
    const fsMod = (await vi.importMock('firebase/firestore')) as {
      writeBatch: ReturnType<typeof vi.fn>;
    };
    fsMod.writeBatch.mockImplementationOnce(() => {
      const staged: Array<[string, unknown]> = [];
      return {
        set: vi.fn((ref: { path: string }, data: unknown) => {
          staged.push([ref.path, data]);
        }),
        commit: vi.fn(() => {
          for (const [p, d] of staged) helpers.docs.set(p, d);
          return Promise.resolve(undefined);
        }),
      };
    });
    fsMod.writeBatch.mockImplementationOnce(() => ({
      set: vi.fn(),
      commit: vi.fn(() => Promise.reject(new Error('rules denied write'))),
    }));

    const { result } = renderHook(() => useSharedCollection());
    await expect(
      result.current.shareCollection({
        collection: sourceCollection(),
        boards: [dashboard('b1'), dashboard('b2')],
        hostUid: 'host-uid',
        hostDisplayName: 'Mr. Teacher',
      })
    ).rejects.toThrow(/Failed to upload all boards/);

    expect(
      helpers.deletedPaths.some((p) => p.startsWith('shared_collections/'))
    ).toBe(true);
  });

  const tree = () => ({
    kind: 'collection' as const,
    sections: [{ id: 'src-collection', name: 'Source' }],
    boardEntries: [
      { id: 'b1', name: 'Warm-up', sectionId: 'src-collection', order: 0 },
      { id: 'b2', name: 'Lesson', sectionId: 'src-collection', order: 1 },
    ],
    defaultBoardId: 'b1',
  });

  const helpersDeletedParent = (
    helpers: { deletedPaths: string[] },
    shareId: string
  ) => helpers.deletedPaths.includes(`shared_collections/${shareId}`);

  const seedSubShare = async () => {
    const { result } = renderHook(() => useSharedCollection());
    const shareId = await result.current.shareSubstituteCollection({
      collection: sourceCollection(),
      boards: [dashboard('b1'), dashboard('b2')],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      collectionId: 'src-collection',
      sourceId: 'src-collection',
      expiresAt: 9999999999999,
      buildingId: 'middle-school',
      ...tree(),
    });
    return { shareId, api: result.current };
  };

  describe('the names file', () => {
    const subShareInput = (boards: Dashboard[]) => ({
      collection: sourceCollection(),
      boards,
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      collectionId: 'src-collection',
      sourceId: 'src-collection',
      expiresAt: 9999999999999,
      buildingId: 'middle-school',
      ...tree(),
    });

    it('stamps the file and its grants on the share it writes', async () => {
      const { result } = renderHook(() => useSharedCollection());
      const writeNames = vi.fn().mockResolvedValue({
        driveFileId: 'names-file',
        driveGrants: [
          {
            email: 'sub@orono.k12.mn.us',
            fileId: 'names-file',
            permissionId: 'p1',
          },
        ],
        failedEmails: [],
      });

      const shareId = await result.current.shareSubstituteCollection({
        ...subShareInput([dashboardWithNames('b1')]),
        names: { write: writeNames },
      });

      const helpers = await getHelpers();
      const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
        namesFileId: string;
        driveGrants: Array<{ fileId: string }>;
      };
      expect(parent.namesFileId).toBe('names-file');
      expect(parent.driveGrants).toEqual([
        {
          email: 'sub@orono.k12.mn.us',
          fileId: 'names-file',
          permissionId: 'p1',
        },
      ]);
      const [, names] = writeNames.mock.calls[0] as [string, SubShareNamesFile];
      expect(names.boards.b1.w1).toEqual({
        firstNames: 'Alice\nBob',
        lastNames: 'Smith\nJones',
        lastResult: { picked: 'Alice Smith' },
      });
    });

    it('puts an open wall’s posts in the file', async () => {
      const { result } = renderHook(() => useSharedCollection());
      const writeNames = vi.fn().mockResolvedValue({
        driveFileId: 'names-file',
        driveGrants: [],
        failedEmails: [],
      });
      const board = {
        ...dashboard('b1'),
        widgets: [
          {
            id: 'w-wall',
            type: 'activity-wall',
            position: { x: 0, y: 0 },
            config: { activeActivityId: 'wall-1' },
          },
        ] as unknown as Dashboard['widgets'],
      };

      await result.current.shareSubstituteCollection({
        ...subShareInput([board]),
        names: {
          write: writeNames,
          readWallPosts: () =>
            Promise.resolve([
              {
                id: 'p1',
                content: 'Ada was here',
                submittedAt: 7,
                status: 'approved',
              },
            ]),
        },
      });

      const [, names] = writeNames.mock.calls[0] as [string, SubShareNamesFile];
      expect(names.boards.b1['w-wall']).toEqual({
        subSharePosts: [
          {
            id: 'p1',
            content: 'Ada was here',
            submittedAt: 7,
            status: 'approved',
          },
        ],
      });
    });

    it('names a wall whose posts it could not read', async () => {
      const { result } = renderHook(() => useSharedCollection());
      const onIncomplete = vi.fn();
      const board = {
        ...dashboard('b1'),
        name: 'Period 2',
        widgets: [
          {
            id: 'w-wall',
            type: 'activity-wall',
            position: { x: 0, y: 0 },
            config: { activeActivityId: 'wall-1' },
          },
        ] as unknown as Dashboard['widgets'],
      };

      await result.current.shareSubstituteCollection({
        ...subShareInput([board]),
        names: {
          write: vi.fn().mockResolvedValue(null),
          readWallPosts: () => Promise.reject(new Error('404')),
          onIncomplete,
        },
      });

      expect(onIncomplete).toHaveBeenCalledWith(['Activity Wall on Period 2']);
    });

    it('writes no file for boards that hold no names', async () => {
      const { result } = renderHook(() => useSharedCollection());
      const writeNames = vi.fn();

      const shareId = await result.current.shareSubstituteCollection({
        ...subShareInput([dashboard('b1')]),
        names: { write: writeNames },
      });

      expect(writeNames).not.toHaveBeenCalled();
      const helpers = await getHelpers();
      const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
        namesFileId?: string;
      };
      expect(parent.namesFileId).toBeUndefined();
    });

    it('rewrites an existing file even when the names are now gone', async () => {
      const { result } = renderHook(() => useSharedCollection());
      const shareId = await result.current.shareSubstituteCollection({
        ...subShareInput([dashboardWithNames('b1')]),
        names: {
          write: () =>
            Promise.resolve({
              driveFileId: 'names-file',
              driveGrants: [],
              failedEmails: [],
            }),
        },
      });
      const writeNames = vi.fn().mockResolvedValue({
        driveFileId: 'names-file',
        driveGrants: [],
        failedEmails: [],
      });

      await result.current.updateSubstituteShare({
        shareId,
        collection: sourceCollection(),
        boards: [dashboard('b1')],
        ...tree(),
        names: { write: writeNames },
      });

      const [id, names, existingFileId] = writeNames.mock.calls[0] as [
        string,
        SubShareNamesFile,
        string,
      ];
      expect(id).toBe(shareId);
      expect(names.boards).toEqual({});
      expect(existingFileId).toBe('names-file');
    });

    it('stores the class list copies and their grants, not the raw files', async () => {
      const { result } = renderHook(() => useSharedCollection());
      const raw = { id: 'r1', name: 'P1', driveFileId: 'raw-1' };
      const copy = { id: 'r1', name: 'P1', driveFileId: 'copy-1' };
      const copyGrant = {
        email: 'sub@orono.k12.mn.us',
        fileId: 'copy-1',
        permissionId: 'p1',
      };
      const rosterCopies = vi.fn().mockResolvedValue({
        sharedRosters: [copy],
        driveGrants: [copyGrant],
      });

      const shareId = await result.current.shareSubstituteCollection({
        ...subShareInput([dashboard('b1')]),
        subEmails: ['sub@orono.k12.mn.us'],
        sharedRosters: [raw],
        rosterCopies,
      });

      const helpers = await getHelpers();
      const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
        sharedRosters: unknown[];
        driveGrants: unknown[];
      };
      expect(rosterCopies).toHaveBeenCalledWith(shareId, undefined);
      expect(parent.sharedRosters).toEqual([copy]);
      expect(parent.driveGrants).toEqual([copyGrant]);

      await result.current.updateSubstituteShare({
        shareId,
        collection: sourceCollection(),
        boards: [dashboard('b1')],
        ...tree(),
        sharedRosters: [raw],
        rosterCopies,
      });

      expect(rosterCopies).toHaveBeenLastCalledWith(shareId, [copy]);
    });

    it('leaves the share without a file when the write fails', async () => {
      const { result } = renderHook(() => useSharedCollection());

      const shareId = await result.current.shareSubstituteCollection({
        ...subShareInput([dashboardWithNames('b1')]),
        names: { write: () => Promise.resolve(null) },
      });

      const helpers = await getHelpers();
      const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
        namesFileId?: string;
      };
      expect(parent.namesFileId).toBeUndefined();
    });
  });

  describe('bundled widget content', () => {
    const drawingBoard = (id: string): Dashboard => ({
      ...dashboard(id),
      widgets: [
        {
          id: 'w1',
          type: 'drawing',
          position: { x: 0, y: 0 },
          config: {
            subcollectionMigrated: true,
            pages: [{ id: 'p1' }],
          },
        },
      ] as unknown as Dashboard['widgets'],
    });

    const seedStrokes = async (boardId: string) => {
      const helpers = await getHelpers();
      helpers.docs.set(
        `users/host-uid/dashboards/${boardId}/drawings/w1/pages/p1/objects/o1`,
        { id: 'o1', z: 1, kind: 'pen' }
      );
    };

    const shareWithDrawing = async (
      boards: Dashboard[],
      onBundle?: (bundle: { failures: unknown[] }) => void,
      calendarIds?: string[]
    ) => {
      const { result } = renderHook(() => useSharedCollection());
      const shareId = await result.current.shareSubstituteCollection({
        collection: sourceCollection(),
        boards,
        hostUid: 'host-uid',
        hostDisplayName: 'Mr. Teacher',
        collectionId: 'src-collection',
        sourceId: 'src-collection',
        expiresAt: 9999999999999,
        buildingId: 'middle-school',
        ...tree(),
        ...(onBundle ? { onBundle: onBundle } : {}),
        ...(calendarIds ? { calendarIds } : {}),
      });
      return { shareId, api: result.current };
    };

    const calendarBoard = (id: string): Dashboard => ({
      ...dashboard(id),
      widgets: [
        {
          id: 'w1',
          type: 'calendar',
          position: { x: 0, y: 0 },
          config: { events: [], personalCalendarIds: ['teacher@school.org'] },
        },
      ] as unknown as Dashboard['widgets'],
    });

    it('mints no token for a share with nothing that needs one', async () => {
      ensureGoogleScopeMock.mockClear();

      await shareWithDrawing([drawingBoard('b1')]);

      expect(ensureGoogleScopeMock).not.toHaveBeenCalled();
    });

    it('reads the teacher’s calendar with their own granted token', async () => {
      ensureGoogleScopeMock.mockResolvedValueOnce('token-abc');
      getEventsMock.mockResolvedValueOnce([
        { date: '2026-09-24', title: 'Staff meeting' },
      ]);

      const { shareId } = await shareWithDrawing(
        [calendarBoard('b1')],
        undefined,
        ['teacher@school.org']
      );

      expect(ensureGoogleScopeMock).toHaveBeenCalledWith('calendar.readonly');
      expect(getEventsMock).toHaveBeenCalled();
      const helpers = await getHelpers();
      const content = helpers.docs.get(
        `shared_collections/${shareId}/content/calendar_w1`
      ) as { kind: string; payload: { events: { title: string }[] } };
      expect(content.kind).toBe('calendar');
      expect(content.payload.events).toEqual([
        { date: '2026-09-24', title: 'Staff meeting' },
      ]);
    });

    it('mints no token and reads nothing for calendars the host did not confirm', async () => {
      ensureGoogleScopeMock.mockClear();
      getEventsMock.mockClear();

      const { shareId } = await shareWithDrawing(
        [calendarBoard('b1')],
        undefined,
        []
      );

      expect(ensureGoogleScopeMock).not.toHaveBeenCalled();
      expect(getEventsMock).not.toHaveBeenCalled();
      const helpers = await getHelpers();
      expect(
        helpers.docs.get(`shared_collections/${shareId}/content/calendar_w1`)
      ).toBeUndefined();
    });

    it.each([
      [
        'only the ticked calendars',
        ['teacher@school.org'],
        ['teacher@school.org'],
      ],
      ['no calendar when none is ticked', [], []],
      [
        'every calendar while safeguards are off',
        undefined,
        ['teacher@school.org', 'family@school.org'],
      ],
    ])(
      'names %s on the board copy building staff can read',
      async (_what, ticked, kept) => {
        if (kept.length > 0) ensureGoogleScopeMock.mockResolvedValueOnce(null);
        const board = calendarBoard('b1');
        board.widgets[0].config = {
          events: [],
          personalCalendarIds: ['teacher@school.org', 'family@school.org'],
        };

        const { shareId } = await shareWithDrawing([board], undefined, ticked);

        const helpers = await getHelpers();
        const copy = helpers.docs.get(
          `shared_collections/${shareId}/boards/b1`
        ) as { dashboard: Dashboard };
        expect(copy.dashboard.widgets[0].config).toEqual({
          events: [],
          personalCalendarIds: kept,
        });
      }
    );

    it('bundles every calendar a widget names when the teacher has no ticked list (safeguards off)', async () => {
      ensureGoogleScopeMock.mockClear();
      getEventsMock.mockClear();
      ensureGoogleScopeMock.mockResolvedValueOnce('token-abc');
      getEventsMock.mockResolvedValueOnce([]);

      const { shareId } = await shareWithDrawing([calendarBoard('b1')]);

      expect(ensureGoogleScopeMock).toHaveBeenCalledWith('calendar.readonly');
      expect(getEventsMock).toHaveBeenCalled();
      const helpers = await getHelpers();
      expect(
        helpers.docs.get(`shared_collections/${shareId}/content/calendar_w1`)
      ).toBeDefined();
    });

    it('tells the teacher when the calendar scope was never granted', async () => {
      ensureGoogleScopeMock.mockResolvedValueOnce(null);
      getEventsMock.mockClear();
      const onBundle = vi.fn();

      await shareWithDrawing([calendarBoard('b1')], onBundle, [
        'teacher@school.org',
      ]);

      const bundle = onBundle.mock.calls[0][0] as {
        failures: { label: string }[];
      };
      expect(bundle.failures.map((f) => f.label)).toEqual([
        'Calendar on Board b1',
      ]);
      expect(getEventsMock).not.toHaveBeenCalled();
    });

    it('writes the teacher’s strokes into the share', async () => {
      await seedStrokes('b1');
      const { shareId } = await shareWithDrawing([drawingBoard('b1')]);

      const helpers = await getHelpers();
      const content = helpers.docs.get(
        `shared_collections/${shareId}/content/drawing_w1`
      ) as { kind: string; payload: { pages: { pageId: string }[] } };
      expect(content.kind).toBe('drawing');
      expect(content.payload.pages).toEqual([
        { pageId: 'p1', objects: [{ id: 'o1', z: 1, kind: 'pen' }] },
      ]);
    });

    it('splits large content items across more than one batch', async () => {
      const helpers = await getHelpers();
      const boards = Array.from({ length: 6 }, (_, index) => {
        const id = `d${index.toString()}`;
        helpers.docs.set(
          `users/host-uid/dashboards/${id}/drawings/${id}-w/pages/p1/objects/o1`,
          { id: 'o1', z: 1, kind: 'pen', data: 'x'.repeat(900_000) }
        );
        const drawing = drawingBoard(id);
        return {
          ...drawing,
          widgets: drawing.widgets.map((w) => ({ ...w, id: `${id}-w` })),
        };
      });
      const fsMod = (await vi.importMock('firebase/firestore')) as {
        writeBatch: ReturnType<typeof vi.fn>;
      };
      const real = fsMod.writeBatch.getMockImplementation() as () => {
        set: (ref: { path: string }, data: unknown) => void;
      };
      const contentBatches: string[][] = [];
      fsMod.writeBatch.mockImplementation(() => {
        const batch = real();
        const paths: string[] = [];
        return {
          ...batch,
          set: (ref: { path: string }, data: unknown) => {
            if (ref.path.includes('/content/')) {
              if (paths.length === 0) contentBatches.push(paths);
              paths.push(ref.path);
            }
            batch.set(ref, data);
          },
        };
      });

      try {
        const { shareId } = await shareWithDrawing(boards);
        for (const { id } of boards) {
          expect(
            helpers.docs.has(
              `shared_collections/${shareId}/content/drawing_${id}-w`
            )
          ).toBe(true);
        }
      } finally {
        fsMod.writeBatch.mockImplementation(real);
      }
      expect(contentBatches.length).toBeGreaterThan(1);
      expect(contentBatches.flat()).toHaveLength(boards.length);
    });

    it('writes a quiz into the share’s keys, not its content', async () => {
      const helpers = await getHelpers();
      helpers.docs.set('users/host-uid/quizzes/q-1', {
        id: 'q-1',
        title: 'Cells',
        driveFileId: 'quiz-file-1',
        questionCount: 1,
        order: 0,
      });
      loadQuizMock.mockResolvedValueOnce({
        id: 'q-1',
        title: 'Cells',
        questions: [
          { id: 'q1', type: 'MC', text: 'Nucleus?', correctAnswer: 'yes' },
        ],
        createdAt: 1,
        updatedAt: 2,
      });
      const quizBoard = {
        ...dashboard('b1'),
        widgets: [
          {
            id: 'w1',
            type: 'quiz',
            position: { x: 0, y: 0 },
            config: { selectedQuizId: 'q-1' },
          },
        ] as unknown as Dashboard['widgets'],
      };

      const { shareId } = await shareWithDrawing([quizBoard]);

      const key = helpers.docs.get(
        `shared_collections/${shareId}/keys/quiz_q-1`
      ) as { kind: string; payload: { quiz: { title: string } } };
      expect(loadQuizMock).toHaveBeenCalledWith('quiz-file-1');
      expect(key.kind).toBe('quiz');
      expect(key.payload.quiz.title).toBe('Cells');
      expect(
        helpers.docs.has(`shared_collections/${shareId}/content/quiz_q-1`)
      ).toBe(false);
    });

    it('writes a quiz’s question bank pulls into the share’s keys', async () => {
      const helpers = await getHelpers();
      helpers.docs.set('users/host-uid/quizzes/q-1', {
        id: 'q-1',
        title: 'Cells',
        driveFileId: 'quiz-file-1',
      });
      helpers.docs.set('users/host-uid/question_banks/bank-1', {
        id: 'bank-1',
        title: 'Organelles',
        driveFileId: 'bank-file-1',
      });
      const mc = (id: string) => ({
        id,
        type: 'MC',
        text: id,
        correctAnswer: 'yes',
        incorrectAnswers: ['no'],
      });
      loadQuizMock.mockImplementation((fileId: string) =>
        Promise.resolve(
          fileId === 'bank-file-1'
            ? {
                id: 'bank-1',
                title: 'Organelles',
                questions: [mc('b1'), mc('b2')],
              }
            : {
                id: 'q-1',
                title: 'Cells',
                questions: [mc('q1')],
                bankSlots: [
                  {
                    id: 'slot-1',
                    bankId: 'bank-1',
                    bankTitle: 'Organelles',
                    mode: 'random',
                    count: 1,
                  },
                ],
              }
        )
      );
      saveQuizMock.mockResolvedValueOnce('resolved-file-1');
      const quizBoard = {
        ...dashboard('b1'),
        widgets: [
          {
            id: 'w1',
            type: 'quiz',
            position: { x: 0, y: 0 },
            config: { selectedQuizId: 'q-1' },
          },
        ] as unknown as Dashboard['widgets'],
      };

      const { shareId } = await shareWithDrawing([quizBoard]);
      loadQuizMock.mockReset();

      const key = helpers.docs.get(
        `shared_collections/${shareId}/keys/quiz_q-1`
      ) as {
        payload: {
          quiz: {
            questions: { id: string }[];
            sessionBankSlots: { count: number; poolQuestionIds: string[] }[];
            resolvedDriveFileId: string;
          };
        };
      };
      expect(key.payload.quiz.questions.map((q) => q.id)).toEqual([
        'q1',
        'b1',
        'b2',
      ]);
      expect(key.payload.quiz.sessionBankSlots).toMatchObject([
        { count: 1, poolQuestionIds: ['b1', 'b2'] },
      ]);
      expect(key.payload.quiz.resolvedDriveFileId).toBe('resolved-file-1');
    });

    it('writes a video activity into the share’s keys, not its content', async () => {
      const helpers = await getHelpers();
      helpers.docs.set('users/host-uid/video_activities/va-1', {
        id: 'va-1',
        title: 'Mitosis',
        youtubeUrl: 'https://youtu.be/abc',
        driveFileId: 'file-1',
      });
      loadQuizMock.mockResolvedValueOnce({
        id: 'va-1',
        title: 'Mitosis',
        youtubeUrl: 'https://youtu.be/abc',
        questions: [
          { id: 'q1', text: 'Which phase?', type: 'MC', timestamp: 30 },
        ],
        createdAt: 1,
        updatedAt: 2,
      });
      const vaBoard = {
        ...dashboard('b1'),
        widgets: [
          {
            id: 'w1',
            type: 'video-activity',
            position: { x: 0, y: 0 },
            config: { selectedActivityId: 'va-1' },
          },
        ] as unknown as Dashboard['widgets'],
      };

      const { shareId } = await shareWithDrawing([vaBoard]);

      expect(loadQuizMock).toHaveBeenCalledWith('file-1');
      const key = helpers.docs.get(
        `shared_collections/${shareId}/keys/videoActivity_va-1`
      ) as {
        kind: string;
        payload: { activity: { title: string; questions: unknown[] } };
      };
      expect(key.kind).toBe('videoActivity');
      expect(key.payload.activity.title).toBe('Mitosis');
      expect(key.payload.activity.questions).toHaveLength(1);
      expect(
        helpers.docs.has(
          `shared_collections/${shareId}/content/videoActivity_va-1`
        )
      ).toBe(false);
    });

    it('writes a guided learning set into the share’s keys, not its content', async () => {
      const helpers = await getHelpers();
      helpers.docs.set('users/host-uid/guided_learning/set-1', {
        id: 'set-1',
        title: 'Plant cell',
        driveFileId: 'file-gl',
      });
      loadSetMock.mockResolvedValueOnce({
        id: 'set-1',
        title: 'Plant cell',
        imageUrls: ['https://storage/one?token=abc'],
        mode: 'guided',
        createdAt: 1,
        updatedAt: 2,
        authorUid: 'host-uid',
        steps: [
          {
            id: 's1',
            xPct: 1,
            yPct: 2,
            imageIndex: 0,
            interactionType: 'question',
            question: { type: 'multiple-choice', correctAnswer: 'Nucleus' },
            tour: { anchorId: 'a1' },
          },
        ],
      });
      const glBoard = {
        ...dashboard('b1'),
        widgets: [
          {
            id: 'w1',
            type: 'guided-learning',
            position: { x: 0, y: 0 },
            config: { view: 'player', playerSetId: 'set-1' },
          },
        ] as unknown as Dashboard['widgets'],
      };

      const { shareId } = await shareWithDrawing([glBoard]);

      expect(loadSetMock).toHaveBeenCalledWith('file-gl');
      const key = helpers.docs.get(
        `shared_collections/${shareId}/keys/guidedLearning_set-1`
      ) as {
        kind: string;
        payload: {
          set: Record<string, unknown> & { steps: Record<string, unknown>[] };
        };
      };
      expect(key.kind).toBe('guidedLearning');
      expect(key.payload.set.steps[0].question).toEqual({
        type: 'multiple-choice',
        correctAnswer: 'Nucleus',
      });
      expect('authorUid' in key.payload.set).toBe(false);
      expect('tour' in key.payload.set.steps[0]).toBe(false);
      expect(
        helpers.docs.has(
          `shared_collections/${shareId}/content/guidedLearning_set-1`
        )
      ).toBe(false);
    });

    it('tells the caller what could not be bundled', async () => {
      const helpers = await getHelpers();
      helpers.failNextGetDocs({ code: 'permission-denied' });
      const onBundle = vi.fn();
      await shareWithDrawing([drawingBoard('b1')], onBundle);

      expect(onBundle).toHaveBeenCalledTimes(1);
      const bundle = onBundle.mock.calls[0][0] as {
        failures: { label: string }[];
      };
      expect(bundle.failures.map((f) => f.label)).toEqual([
        'Drawing on Board b1',
      ]);
    });

    it('keeps the last good bundle when a re-push cannot read the item', async () => {
      await seedStrokes('b1');
      const { shareId, api } = await shareWithDrawing([drawingBoard('b1')]);
      const contentPath = `shared_collections/${shareId}/content/drawing_w1`;
      const helpers = await getHelpers();
      const before = helpers.docs.get(contentPath);
      expect(before).toBeDefined();

      helpers.failNextGetDocs({ code: 'unavailable' });
      const onBundle = vi.fn();
      await api.updateSubstituteShare({
        shareId,
        collection: sourceCollection(),
        boards: [drawingBoard('b1')],
        onBundle: onBundle as never,
        ...tree(),
      });

      expect(onBundle).toHaveBeenCalledTimes(1);
      expect(helpers.docs.get(contentPath)).toEqual(before);
    });

    it('leaves the version alone when the content write fails', async () => {
      await seedStrokes('b1');
      const { shareId, api } = await shareWithDrawing([drawingBoard('b1')]);
      const fsMod = (await vi.importMock('firebase/firestore')) as {
        writeBatch: ReturnType<typeof vi.fn>;
      };
      const real = fsMod.writeBatch.getMockImplementation() as () => unknown;
      fsMod.writeBatch.mockImplementationOnce(real);
      fsMod.writeBatch.mockImplementationOnce(real);
      fsMod.writeBatch.mockImplementationOnce(() => ({
        set: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        commit: vi.fn(() => Promise.reject(new Error('rules denied write'))),
      }));

      await expect(
        api.updateSubstituteShare({
          shareId,
          collection: sourceCollection(),
          boards: [drawingBoard('b1')],
          ...tree(),
        })
      ).rejects.toThrow();

      const helpers = await getHelpers();
      const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
        contentVersion: number;
      };
      expect(parent.contentVersion).toBe(1);
    });

    it('drops content the next push no longer covers', async () => {
      await seedStrokes('b1');
      const { shareId, api } = await shareWithDrawing([drawingBoard('b1')]);
      const contentPath = `shared_collections/${shareId}/content/drawing_w1`;
      const helpers = await getHelpers();
      expect(helpers.docs.has(contentPath)).toBe(true);

      await api.updateSubstituteShare({
        shareId,
        collection: sourceCollection(),
        boards: [dashboard('b2')],
        ...tree(),
      });

      expect(helpers.docs.has(contentPath)).toBe(false);
      expect(helpers.deletedPaths).toContain(contentPath);
    });
  });

  it('shareSubstituteCollection writes the walk order, sections and version', async () => {
    const { shareId } = await seedSubShare();
    const helpers = await getHelpers();
    const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
      kind: string;
      sections: { id: string }[];
      boards: { id: string; name: string; order: number }[];
      defaultBoardId: string;
      contentVersion: number;
      updatedAt: number;
    };
    expect(parent.kind).toBe('collection');
    expect(parent.sections).toEqual([{ id: 'src-collection', name: 'Source' }]);
    expect(parent.boards.map((b) => b.name)).toEqual(['Warm-up', 'Lesson']);
    expect(parent.defaultBoardId).toBe('b1');
    expect(parent.contentVersion).toBe(1);
    expect(parent.updatedAt).toBeGreaterThan(0);
  });

  it('a substitute snapshot keeps the pen marks a copy share drops', async () => {
    const { result } = renderHook(() => useSharedCollection());
    const inked = {
      ...dashboard('b1'),
      annotationOverlay: { objects: [{ id: 'stroke-1' }] },
    } as unknown as Dashboard;
    const subId = await result.current.shareSubstituteCollection({
      collection: sourceCollection(),
      boards: [inked],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      collectionId: 'src-collection',
      sourceId: 'src-collection',
      expiresAt: 9999999999999,
      buildingId: 'middle-school',
      ...tree(),
    });
    const copyId = await result.current.shareCollection({
      collection: sourceCollection(),
      boards: [inked],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
    });
    const helpers = await getHelpers();
    const read = (shareId: string) =>
      (
        helpers.docs.get(`shared_collections/${shareId}/boards/b1`) as {
          dashboard: Dashboard;
        }
      ).dashboard;
    expect(read(subId).annotationOverlay).toEqual({
      objects: [{ id: 'stroke-1' }],
    });
    expect(read(copyId).annotationOverlay).toBeUndefined();
  });

  it('updateSubstituteShare bumps the version and drops removed boards', async () => {
    const { shareId, api } = await seedSubShare();
    await api.updateSubstituteShare({
      shareId,
      collection: sourceCollection(),
      boards: [dashboard('b1')],
      kind: 'collection',
      sections: [{ id: 'src-collection', name: 'Source' }],
      boardEntries: [
        { id: 'b1', name: 'Warm-up', sectionId: 'src-collection', order: 0 },
      ],
      defaultBoardId: 'b1',
    });
    const helpers = await getHelpers();
    const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
      boardIds: string[];
      contentVersion: number;
      expiresAt: number;
    };
    expect(parent.boardIds).toEqual(['b1']);
    expect(parent.contentVersion).toBe(2);
    expect(parent.expiresAt).toBe(9999999999999);
    expect(
      helpers.deletedPaths.includes(`shared_collections/${shareId}/boards/b2`)
    ).toBe(true);
    expect(helpers.docs.has(`shared_collections/${shareId}/boards/b1`)).toBe(
      true
    );
  });

  it('updateSubstituteShare says the share is still live when a board batch fails', async () => {
    const { shareId, api } = await seedSubShare();
    const fsMod = (await vi.importMock('firebase/firestore')) as {
      writeBatch: ReturnType<typeof vi.fn>;
    };
    fsMod.writeBatch.mockImplementationOnce(() => ({
      update: vi.fn(),
      set: vi.fn(),
      commit: vi.fn(() => Promise.resolve(undefined)),
    }));
    fsMod.writeBatch.mockImplementationOnce(() => ({
      set: vi.fn(),
      commit: vi.fn(() => Promise.reject(new Error('rules denied write'))),
    }));

    await expect(
      api.updateSubstituteShare({
        shareId,
        collection: sourceCollection(),
        boards: [dashboard('b1')],
        kind: 'collection',
        sections: [{ id: 'src-collection', name: 'Source' }],
        boardEntries: [
          { id: 'b1', name: 'Warm-up', sectionId: 'src-collection', order: 0 },
        ],
      })
    ).rejects.toThrow(/still has the share/);
    expect(helpersDeletedParent(await getHelpers(), shareId)).toBe(false);
  });

  it('updateSubstituteShare keeps grant records it no longer resolves', async () => {
    const { result } = renderHook(() => useSharedCollection());
    const shareId = await result.current.shareSubstituteCollection({
      collection: sourceCollection(),
      boards: [dashboard('b1')],
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      collectionId: 'src-collection',
      sourceId: 'src-collection',
      expiresAt: 9999999999999,
      buildingId: 'middle-school',
      ...tree(),
      driveGrants: [
        {
          email: 'sub-a@orono.k12.mn.us',
          fileId: 'file-1',
          permissionId: 'p1',
        },
      ],
    });
    await result.current.updateSubstituteShare({
      shareId,
      collection: sourceCollection(),
      boards: [dashboard('b1')],
      kind: 'collection',
      sections: [{ id: 'src-collection', name: 'Source' }],
      boardEntries: [
        { id: 'b1', name: 'Warm-up', sectionId: 'src-collection', order: 0 },
      ],
      driveGrants: [
        {
          email: 'sub-b@orono.k12.mn.us',
          fileId: 'file-1',
          permissionId: 'p2',
        },
      ],
    });
    const helpers = await getHelpers();
    const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
      driveGrants: { permissionId: string }[];
    };
    expect(parent.driveGrants.map((g) => g.permissionId)).toEqual(['p1', 'p2']);
  });

  it('extendSubstituteShare moves the expiry without touching the boards', async () => {
    const { shareId, api } = await seedSubShare();
    await api.extendSubstituteShare(shareId, 123456789);
    const helpers = await getHelpers();
    const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
      expiresAt: number;
      boardIds: string[];
    };
    expect(parent.expiresAt).toBe(123456789);
    expect(parent.boardIds).toEqual(['b1', 'b2']);
  });

  it('expireSubstituteShare stamps the expiry in the past and keeps the docs', async () => {
    const { shareId, api } = await seedSubShare();
    await api.expireSubstituteShare(shareId);
    const helpers = await getHelpers();
    const parent = helpers.docs.get(`shared_collections/${shareId}`) as {
      expiresAt: number;
    };
    expect(parent.expiresAt).toBeLessThan(Date.now());
    expect(helpers.docs.has(`shared_collections/${shareId}/boards/b1`)).toBe(
      true
    );
  });

  it('listHostSubShares skips copy shares and expired ones, newest first', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('shared_collections/live-2', {
      shareId: 'live-2',
      hostUid: 'host-uid',
      intendedMode: 'substitute',
      expiresAt: Date.now() + 60_000,
      createdAt: 2,
      updatedAt: 20,
    });
    helpers.docs.set('shared_collections/live-1', {
      shareId: 'live-1',
      hostUid: 'host-uid',
      intendedMode: 'substitute',
      expiresAt: Date.now() + 60_000,
      createdAt: 1,
      updatedAt: 30,
    });
    helpers.docs.set('shared_collections/gone', {
      shareId: 'gone',
      hostUid: 'host-uid',
      intendedMode: 'substitute',
      expiresAt: Date.now() - 60_000,
      createdAt: 3,
    });
    helpers.docs.set('shared_collections/copy', {
      shareId: 'copy',
      hostUid: 'host-uid',
      intendedMode: 'copy',
      createdAt: 4,
    });
    const { result } = renderHook(() => useSharedCollection());
    const shares = await result.current.listHostSubShares('host-uid');
    expect(shares.map((s) => s.shareId)).toEqual(['live-1', 'live-2']);
  });

  it('loadSharedCollection returns not-found when parent doc is missing', async () => {
    const { result } = renderHook(() => useSharedCollection());
    const loaded = await result.current.loadSharedCollection('missing-id');
    expect(loaded).toEqual({ ok: false, reason: 'not-found' });
  });

  it('loadSharedCollection returns ok=true with meta for a valid copy share', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('shared_collections/share-copy-1', {
      shareId: 'share-copy-1',
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Teacher',
      intendedMode: 'copy',
      collection: { name: 'Copy Share' },
      boardIds: ['b1'],
      createdAt: 100,
    });
    const { result } = renderHook(() => useSharedCollection());
    const loaded = await result.current.loadSharedCollection('share-copy-1');
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.meta.intendedMode).toBe('copy');
      expect(loaded.meta.boardIds).toEqual(['b1']);
    }
  });

  it('loadSharedCollection returns ok=true for non-expired substitute share', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('shared_collections/share-sub-1', {
      shareId: 'share-sub-1',
      hostUid: 'host-uid',
      hostDisplayName: 'Mr. Sub',
      intendedMode: 'substitute',
      collection: { name: 'Substitute Share' },
      boardIds: ['b1'],
      createdAt: 100,
      expiresAt: Date.now() + 86400000, // +1 day
      buildingId: 'middle-school',
    });
    const { result } = renderHook(() => useSharedCollection());
    const loaded = await result.current.loadSharedCollection('share-sub-1');
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.meta.intendedMode).toBe('substitute');
      expect(loaded.meta.buildingId).toBe('middle-school');
    }
  });

  it('loadSharedCollection returns expired result for an expired substitute share', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('shared_collections/expired', {
      shareId: 'expired',
      intendedMode: 'substitute',
      expiresAt: Date.now() - 1000,
      boardIds: [],
      collection: { name: 'gone' },
    });
    const { result } = renderHook(() => useSharedCollection());
    const loaded = await result.current.loadSharedCollection('expired');
    expect(loaded).toEqual({ ok: false, reason: 'expired' });
  });

  it('loadSharedCollection returns unauthorized when rules reject the read', async () => {
    const helpers = await getHelpers();
    helpers.failNextGetDoc({ code: 'permission-denied' });
    const { result } = renderHook(() => useSharedCollection());
    const loaded = await result.current.loadSharedCollection('blocked');
    expect(loaded).toEqual({ ok: false, reason: 'unauthorized' });
  });

  it('loadSharedCollection returns generic error reason on non-permission failure', async () => {
    const helpers = await getHelpers();
    helpers.failNextGetDoc(new Error('network unreachable'));
    const { result } = renderHook(() => useSharedCollection());
    const loaded = await result.current.loadSharedCollection('flaky');
    expect(loaded).toEqual({ ok: false, reason: 'error' });
  });

  it('loadSharedCollectionBoards returns boards in boardIds order', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('shared_collections/s1/boards/b1', {
      boardId: 'b1',
      dashboard: dashboard('b1'),
    });
    helpers.docs.set('shared_collections/s1/boards/b2', {
      boardId: 'b2',
      dashboard: dashboard('b2'),
    });
    const { result } = renderHook(() => useSharedCollection());
    const boards = await result.current.loadSharedCollectionBoards('s1', [
      'b2',
      'b1',
    ]);
    expect(boards.map((b) => b.id)).toEqual(['b2', 'b1']);
  });

  it('loadSharedCollectionBoards filters boardIds that are missing from the subcollection', async () => {
    const helpers = await getHelpers();
    helpers.docs.set('shared_collections/s2/boards/b1', {
      boardId: 'b1',
      dashboard: dashboard('b1'),
    });
    const { result } = renderHook(() => useSharedCollection());
    const boards = await result.current.loadSharedCollectionBoards('s2', [
      'b1',
      'missing',
    ]);
    expect(boards.map((b) => b.id)).toEqual(['b1']);
  });

  it('loadSharedCollectionBoards returns [] when the getDocs query fails', async () => {
    const helpers = await getHelpers();
    helpers.failNextGetDocs(new Error('network unreachable'));
    const { result } = renderHook(() => useSharedCollection());
    const boards = await result.current.loadSharedCollectionBoards('s3', [
      'b1',
    ]);
    expect(boards).toEqual([]);
  });
});
