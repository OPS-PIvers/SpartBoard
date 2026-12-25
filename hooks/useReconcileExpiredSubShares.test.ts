import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import * as paging from '@/utils/firestorePaging';
import {
  reconcileExpiredSubShares,
  useReconcileExpiredSubShares,
} from './useReconcileExpiredSubShares';
import type { GoogleDriveService } from '@/utils/googleDriveService';

const cleanupCalls = vi.hoisted(() => ({
  handler: vi.fn((_req: unknown): Promise<{ data: unknown }> =>
    Promise.resolve({ data: { records: [] } })
  ),
}));

vi.mock('firebase/firestore');
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(() => (req: unknown) => cleanupCalls.handler(req)),
}));
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/firestorePaging');

interface FakeShare {
  id: string;
  expiresAt?: number;
  namesFileId?: string;
  sharedRosters?: Array<{ id: string; name: string; driveFileId: string }>;
  driveGrants?: Array<{
    email?: string;
    fileId?: string;
    permissionId?: string;
  }>;
}

function makeShareSnap(share: FakeShare) {
  const { id, ...data } = share;
  return {
    id,
    ref: { id } as unknown as firestore.DocumentReference,
    data: () => data,
  };
}

function makeCollectionSnap(share: FakeShare) {
  const { id, ...data } = share;
  return {
    id,
    ref: {
      id,
      parent: { id: 'shared_collections' },
    } as unknown as firestore.DocumentReference,
    data: () => data,
  };
}

const HOST = 'teacher@school.org';

type FakePermission = Awaited<ReturnType<GoogleDriveService['getPermission']>>;

function makeDriveService() {
  const deletePermission = vi.fn().mockResolvedValue(undefined);
  const trashFile = vi.fn().mockResolvedValue(undefined);
  const getPermission = vi.fn(
    (_fileId: string, permissionId: string): Promise<FakePermission | null> =>
      Promise.resolve({
        id: permissionId,
        type: 'user',
        role: 'reader',
        emailAddress: 's@x',
      })
  );
  const getFileNameIfExists = vi.fn((fileId: string): Promise<string | null> =>
    Promise.resolve(`${fileId.replace(/^names-/, '')}-names.json`)
  );
  const getSignedInEmail = vi.fn((): Promise<string | null> =>
    Promise.resolve(HOST)
  );
  const driveService = {
    deletePermission,
    trashFile,
    getPermission,
    getFileNameIfExists,
    getSignedInEmail,
  } as unknown as GoogleDriveService;
  return {
    driveService,
    deletePermission,
    trashFile,
    getPermission,
    getFileNameIfExists,
    getSignedInEmail,
  };
}

function setCleanupMarker(pending: boolean) {
  (firestore.getDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    exists: () => true,
    get: (field: string) =>
      field === 'subShareCleanupsPending' && pending ? true : undefined,
  });
}

describe('useReconcileExpiredSubShares', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cleanupCalls.handler.mockImplementation(() =>
      Promise.resolve({ data: { records: [] } })
    );
    setCleanupMarker(false);
    window.sessionStorage.clear();
    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue('shared_boards');
    (firestore.where as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (...args: unknown[]) => ({ __where: args })
    );
    (firestore.query as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (...args: unknown[]) => ({ __query: args })
    );
    (
      firestore.deleteDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue(undefined);
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ docs: [] });
  });

  it('reads shares via readAllDocsPaged (bounded) for BOTH share surfaces, never an unbounded getDocs', async () => {
    (
      paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue([]);

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService: makeDriveService().driveService,
      })
    );

    await waitFor(() =>
      expect(paging.readAllDocsPaged).toHaveBeenCalledTimes(2)
    );
    expect(firestore.getDocs).not.toHaveBeenCalled();
  });

  it('revokes grants for expired shares and deletes those docs, leaving active shares untouched', async () => {
    const now = Date.now();
    const expired = makeShareSnap({
      id: 'expired-1',
      expiresAt: now - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-1', permissionId: 'perm-1' }],
    });
    const active = makeShareSnap({
      id: 'active-1',
      expiresAt: now + 60_000,
      driveGrants: [{ email: 's@x', fileId: 'file-2', permissionId: 'perm-2' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([expired, active])
      .mockResolvedValueOnce([]);
    const { driveService, deletePermission } = makeDriveService();

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() =>
      expect(deletePermission).toHaveBeenCalledWith('file-1', 'perm-1')
    );
    expect(deletePermission).not.toHaveBeenCalledWith('file-2', 'perm-2');
    expect(firestore.deleteDoc).toHaveBeenCalledTimes(1);
    expect(firestore.deleteDoc).toHaveBeenCalledWith(expired.ref);
  });

  it('trashes an expired share’s names file and keeps an active one', async () => {
    const now = Date.now();
    const expired = makeCollectionSnap({
      id: 'expired',
      expiresAt: now - 1000,
      namesFileId: 'names-expired',
    });
    const active = makeCollectionSnap({
      id: 'active',
      expiresAt: now + 60_000,
      namesFileId: 'names-active',
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([expired, active]);
    const { driveService, trashFile } = makeDriveService();

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() =>
      expect(trashFile).toHaveBeenCalledWith('names-expired')
    );
    expect(trashFile).not.toHaveBeenCalledWith('names-active');
    expect(firestore.deleteDoc).toHaveBeenCalledWith(expired.ref);
  });

  it('trashes an expired share’s class list copies and never the raw class list', async () => {
    const now = Date.now();
    const expired = makeShareSnap({
      id: 'expired',
      expiresAt: now - 1000,
      driveGrants: [
        { email: 's@x', fileId: 'copy-1', permissionId: 'p1' },
        { email: 's@x', fileId: 'raw-1', permissionId: 'p2' },
      ],
      sharedRosters: [
        { id: 'r2', name: 'P2', driveFileId: 'copy-2' },
        { id: 'r3', name: 'P3', driveFileId: 'other-share-copy' },
      ],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([expired])
      .mockResolvedValueOnce([]);
    const { driveService, trashFile, getFileNameIfExists } =
      makeDriveService();
    const names: Record<string, string> = {
      'copy-1': 'expired-roster-r1.json',
      'copy-2': 'expired-roster-r2.json',
      'raw-1': 'r1.json',
      'other-share-copy': 'active-roster-r3.json',
    };
    getFileNameIfExists.mockImplementation((fileId: string) =>
      Promise.resolve(names[fileId] ?? null)
    );

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);

    expect(trashFile).toHaveBeenCalledWith('copy-1');
    expect(trashFile).toHaveBeenCalledWith('copy-2');
    expect(trashFile).not.toHaveBeenCalledWith('raw-1');
    expect(trashFile).not.toHaveBeenCalledWith('other-share-copy');
    expect(firestore.deleteDoc).toHaveBeenCalledWith(expired.ref);
  });

  it('trashes the class list copies named in a cleanup record', async () => {
    setCleanupMarker(true);
    cleanupCalls.handler.mockImplementation((req: unknown) =>
      Promise.resolve({
        data:
          (req as { op: string }).op === 'list'
            ? {
                records: [
                  {
                    id: 'shared_boards-gone',
                    shareId: 'gone',
                    driveGrants: [{ fileId: 'copy-9', permissionId: 'p9' }],
                  },
                ],
              }
            : { cleared: true },
      })
    );
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const { driveService, trashFile, getFileNameIfExists } =
      makeDriveService();
    getFileNameIfExists.mockResolvedValue('gone-roster-r9.json');

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);

    expect(trashFile).toHaveBeenCalledWith('copy-9');
  });

  it('keeps the share doc when its names file cannot be trashed', async () => {
    const now = Date.now();
    const expired = makeCollectionSnap({
      id: 'expired',
      expiresAt: now - 1000,
      namesFileId: 'names-expired',
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([expired]);
    const { driveService, trashFile } = makeDriveService();
    trashFile.mockRejectedValue(new Error('drive down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() => expect(trashFile).toHaveBeenCalled());
    expect(firestore.deleteDoc).not.toHaveBeenCalled();
  });

  it('never trashes a names file on a board share or one not named for the share', async () => {
    const now = Date.now();
    const boardShare = makeShareSnap({
      id: 'planted-board',
      expiresAt: now - 1000,
      namesFileId: 'victim-roster',
    });
    const collectionShare = makeCollectionSnap({
      id: 'planted-coll',
      expiresAt: now - 1000,
      namesFileId: 'victim-roster-2',
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([boardShare])
      .mockResolvedValueOnce([collectionShare]);
    const { driveService, trashFile, getFileNameIfExists } = makeDriveService();
    getFileNameIfExists.mockResolvedValue('Period 3 roster.json');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() => expect(firestore.deleteDoc).toHaveBeenCalledTimes(2));
    expect(getFileNameIfExists).toHaveBeenCalledTimes(1);
    expect(getFileNameIfExists).toHaveBeenCalledWith('victim-roster-2');
    expect(trashFile).not.toHaveBeenCalled();
  });

  it('revokes only user reader grants, including an alias, and skips a gone one', async () => {
    const now = Date.now();
    const planted = makeShareSnap({
      id: 'planted',
      expiresAt: now - 1000,
      driveGrants: [
        { email: 's@x', fileId: 'file-1', permissionId: 'perm-owner' },
        { email: 's@x', fileId: 'file-2', permissionId: 'perm-coteacher' },
        { email: 'x', fileId: 'file-3', permissionId: 'perm-x' },
        { email: 's@x', fileId: 'file-4', permissionId: 'perm-gone' },
      ],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([planted])
      .mockResolvedValueOnce([]);
    const { driveService, deletePermission, getPermission } =
      makeDriveService();
    getPermission.mockImplementation((_fileId, permissionId) =>
      Promise.resolve(
        permissionId === 'perm-owner'
          ? {
              id: permissionId,
              type: 'user',
              role: 'owner',
              emailAddress: 's@x',
            }
          : permissionId === 'perm-coteacher'
            ? {
                id: permissionId,
                type: 'user',
                role: 'reader',
                emailAddress: 'primary@x',
              }
            : permissionId === 'perm-gone'
              ? null
              : { id: permissionId, type: 'anyone', role: 'reader' }
      )
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() => expect(firestore.deleteDoc).toHaveBeenCalledTimes(1));
    expect(getPermission).toHaveBeenCalledTimes(4);
    expect(deletePermission).toHaveBeenCalledTimes(1);
    expect(deletePermission).toHaveBeenCalledWith('file-2', 'perm-coteacher');
  });

  it('does NOT revoke a file permission still referenced by an active share', async () => {
    const now = Date.now();
    const expired = makeShareSnap({
      id: 'expired-1',
      expiresAt: now - 1000,
      driveGrants: [
        { email: 's@x', fileId: 'file-1', permissionId: 'perm-shared' },
      ],
    });
    const active = makeShareSnap({
      id: 'active-1',
      expiresAt: now + 60_000,
      driveGrants: [
        { email: 's@x', fileId: 'file-1', permissionId: 'perm-shared' },
      ],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([expired, active])
      .mockResolvedValueOnce([]);
    const { driveService, deletePermission } = makeDriveService();

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() => expect(firestore.deleteDoc).toHaveBeenCalledTimes(1));
    expect(deletePermission).not.toHaveBeenCalled();
  });

  it('revokes an expired grant when an active share holds the same sub on another file', async () => {
    const now = Date.now();
    const expired = makeShareSnap({
      id: 'expired-1',
      expiresAt: now - 1000,
      driveGrants: [
        { email: 's@x', fileId: 'file-1', permissionId: 'perm-shared' },
      ],
    });
    const active = makeShareSnap({
      id: 'active-1',
      expiresAt: now + 60_000,
      driveGrants: [
        { email: 's@x', fileId: 'file-3', permissionId: 'perm-shared' },
      ],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([expired, active])
      .mockResolvedValueOnce([]);
    const { driveService, deletePermission } = makeDriveService();

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() => expect(firestore.deleteDoc).toHaveBeenCalledTimes(1));
    expect(deletePermission).toHaveBeenCalledWith('file-1', 'perm-shared');
  });

  it('reaps a Collection share boards/ subcollection before deleting the parent, and refcounts grants across both surfaces', async () => {
    const now = Date.now();
    const activeBoard = makeShareSnap({
      id: 'active-board',
      expiresAt: now + 60_000,
      driveGrants: [
        { email: 's@x', fileId: 'file-1', permissionId: 'perm-shared' },
      ],
    });
    const boardDocRefs = [
      { __board: 'b1' } as unknown as firestore.DocumentReference,
      { __board: 'b2' } as unknown as firestore.DocumentReference,
    ];
    const collectionRef = {
      id: 'expired-coll',
      parent: { id: 'shared_collections' },
      collection: vi.fn(() => ({ __boardsCol: true })),
    } as unknown as firestore.DocumentReference;
    const expiredCollection = {
      id: 'expired-coll',
      ref: collectionRef,
      data: () => ({
        expiresAt: now - 1000,
        driveGrants: [
          { email: 's@x', fileId: 'file-1', permissionId: 'perm-shared' },
        ],
      }),
    };

    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([activeBoard])
      .mockResolvedValueOnce([expiredCollection]);

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ docs: boardDocRefs.map((ref) => ({ ref })) });

    const { driveService, deletePermission } = makeDriveService();
    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService,
      })
    );

    await waitFor(() =>
      expect(firestore.deleteDoc).toHaveBeenCalledWith(collectionRef)
    );
    expect(deletePermission).not.toHaveBeenCalled();
    expect(firestore.deleteDoc).toHaveBeenCalledWith(boardDocRefs[0]);
    expect(firestore.deleteDoc).toHaveBeenCalledWith(boardDocRefs[1]);
  });

  it('reaps content/ and keys/ alongside boards/', async () => {
    const now = Date.now();
    const collectionRef = {
      id: 'expired-coll',
      parent: { id: 'shared_collections' },
      collection: vi.fn((_ref: unknown, name: string) => ({ __col: name })),
    } as unknown as firestore.DocumentReference;
    const expiredCollection = {
      id: 'expired-coll',
      ref: collectionRef,
      data: () => ({ expiresAt: now - 1000 }),
    };

    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([expiredCollection]);

    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation((_ref: unknown, name: string) => ({ __col: name }));
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation((col: { __col: string }) =>
      Promise.resolve({ docs: [{ ref: { __sub: col.__col } }] })
    );

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService: makeDriveService().driveService,
      })
    );

    await waitFor(() =>
      expect(firestore.deleteDoc).toHaveBeenCalledWith(collectionRef)
    );
    for (const name of ['boards', 'content', 'keys']) {
      expect(firestore.deleteDoc).toHaveBeenCalledWith({ __sub: name });
    }
  });

  it('does not call the cleanup callable when the profile has no marker', async () => {
    const expired = makeShareSnap({
      id: 'expired-1',
      expiresAt: Date.now() - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-1', permissionId: 'perm-1' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([expired])
      .mockResolvedValueOnce([]);
    const { driveService, deletePermission } = makeDriveService();

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);

    expect(firestore.getDoc).toHaveBeenCalledTimes(1);
    expect(cleanupCalls.handler).not.toHaveBeenCalled();
    expect(deletePermission).toHaveBeenCalledWith('file-1', 'perm-1');
  });

  it('skips the cleanup callable when the marker cannot be read', async () => {
    (
      paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue([]);
    (firestore.getDoc as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('offline')
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await reconcileExpiredSubShares(
      'teacher-1',
      makeDriveService().driveService,
      HOST
    );
    warn.mockRestore();

    expect(cleanupCalls.handler).not.toHaveBeenCalled();
  });

  it('keeps an expired share whose permission and file are missing when Drive is another account', async () => {
    const now = Date.now();
    const share = makeShareSnap({
      id: 'unseen',
      expiresAt: now - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-9', permissionId: 'perm-9' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([share])
      .mockResolvedValueOnce([]);
    const {
      driveService,
      getPermission,
      getFileNameIfExists,
      getSignedInEmail,
    } = makeDriveService();
    getPermission.mockResolvedValue(null);
    getFileNameIfExists.mockResolvedValue(null);
    getSignedInEmail.mockResolvedValue('other@gmail.com');
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      reconcileExpiredSubShares('teacher-1', driveService, HOST)
    ).rejects.toThrow('partial failure');
    error.mockRestore();
    warn.mockRestore();

    expect(getFileNameIfExists).toHaveBeenCalledWith('file-9');
    expect(firestore.deleteDoc).not.toHaveBeenCalled();
  });

  it('deletes an expired share whose file was deleted when Drive is the signed-in account', async () => {
    const now = Date.now();
    const share = makeShareSnap({
      id: 'deleted-class',
      expiresAt: now - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-9', permissionId: 'perm-9' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([share])
      .mockResolvedValueOnce([]);
    const {
      driveService,
      getPermission,
      getFileNameIfExists,
      getSignedInEmail,
    } = makeDriveService();
    getPermission.mockResolvedValue(null);
    getFileNameIfExists.mockResolvedValue(null);
    getSignedInEmail.mockResolvedValue('Teacher@School.ORG');

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);

    expect(getSignedInEmail).toHaveBeenCalledTimes(1);
    expect(firestore.deleteDoc).toHaveBeenCalledWith(share.ref);
  });

  it('keeps an expired share whose file is missing when the Drive account lookup fails', async () => {
    const now = Date.now();
    const share = makeShareSnap({
      id: 'unknown',
      expiresAt: now - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-9', permissionId: 'perm-9' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([share])
      .mockResolvedValueOnce([]);
    const {
      driveService,
      getPermission,
      getFileNameIfExists,
      getSignedInEmail,
    } = makeDriveService();
    getPermission.mockResolvedValue(null);
    getFileNameIfExists.mockResolvedValue(null);
    getSignedInEmail.mockRejectedValue(new Error('Drive 500'));
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      reconcileExpiredSubShares('teacher-1', driveService, HOST)
    ).rejects.toThrow('partial failure');
    error.mockRestore();
    warn.mockRestore();

    expect(firestore.deleteDoc).not.toHaveBeenCalled();
  });

  it('keeps an expired share whose file is missing when the signed-in email is unknown', async () => {
    const now = Date.now();
    const share = makeShareSnap({
      id: 'no-email',
      expiresAt: now - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-9', permissionId: 'perm-9' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([share])
      .mockResolvedValueOnce([]);
    const { driveService, getPermission, getFileNameIfExists } =
      makeDriveService();
    getPermission.mockResolvedValue(null);
    getFileNameIfExists.mockResolvedValue(null);
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      reconcileExpiredSubShares('teacher-1', driveService, null)
    ).rejects.toThrow('partial failure');
    error.mockRestore();
    warn.mockRestore();

    expect(firestore.deleteDoc).not.toHaveBeenCalled();
  });

  it('clears a cleanup record whose file was deleted when Drive is the signed-in account', async () => {
    setCleanupMarker(true);
    (
      paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue([]);
    cleanupCalls.handler.mockImplementation((req: unknown) =>
      Promise.resolve({
        data:
          (req as { op: string }).op === 'list'
            ? {
                records: [
                  {
                    id: 'shared_boards-b-3',
                    shareId: 'b-3',
                    driveGrants: [{ fileId: 'file-6', permissionId: 'perm-6' }],
                  },
                ],
              }
            : { cleared: true },
      })
    );
    const { driveService, getPermission, getFileNameIfExists } =
      makeDriveService();
    getPermission.mockResolvedValue(null);
    getFileNameIfExists.mockResolvedValue(null);

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);

    expect(cleanupCalls.handler).toHaveBeenCalledWith({
      op: 'clear',
      id: 'shared_boards-b-3',
    });
  });

  it('deletes an expired share whose permission is missing when the file is readable', async () => {
    const now = Date.now();
    const share = makeShareSnap({
      id: 'gone',
      expiresAt: now - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-9', permissionId: 'perm-9' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([share])
      .mockResolvedValueOnce([]);
    const { driveService, getPermission, deletePermission } =
      makeDriveService();
    getPermission.mockResolvedValue(null);

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);

    expect(deletePermission).not.toHaveBeenCalled();
    expect(firestore.deleteDoc).toHaveBeenCalledWith(share.ref);
  });

  it('keeps a cleanup record whose permission and file are missing when Drive is another account', async () => {
    setCleanupMarker(true);
    (
      paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue([]);
    cleanupCalls.handler.mockImplementation((req: unknown) =>
      Promise.resolve({
        data:
          (req as { op: string }).op === 'list'
            ? {
                records: [
                  {
                    id: 'shared_boards-b-2',
                    shareId: 'b-2',
                    driveGrants: [{ fileId: 'file-5', permissionId: 'perm-5' }],
                  },
                ],
              }
            : { cleared: true },
      })
    );
    const {
      driveService,
      getPermission,
      getFileNameIfExists,
      getSignedInEmail,
    } = makeDriveService();
    getPermission.mockResolvedValue(null);
    getFileNameIfExists.mockResolvedValue(null);
    getSignedInEmail.mockResolvedValue('other@gmail.com');
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      reconcileExpiredSubShares('teacher-1', driveService, HOST)
    ).rejects.toThrow('partial failure');
    error.mockRestore();
    warn.mockRestore();

    expect(cleanupCalls.handler).not.toHaveBeenCalledWith(
      expect.objectContaining({ op: 'clear' })
    );
  });

  it('revokes from the host cleanup records, skips a live grant and clears each record', async () => {
    setCleanupMarker(true);
    const now = Date.now();
    const live = makeShareSnap({
      id: 'live-1',
      expiresAt: now + 60_000,
      driveGrants: [{ email: 's@x', fileId: 'file-1', permissionId: 'perm-1' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([live])
      .mockResolvedValueOnce([]);
    cleanupCalls.handler.mockImplementation((req: unknown) =>
      Promise.resolve({
        data:
          (req as { op: string }).op === 'list'
            ? {
                records: [
                  {
                    id: 'shared_collections-col-9',
                    shareId: 'col-9',
                    driveGrants: [
                      { fileId: 'file-1', permissionId: 'perm-1' },
                      { fileId: 'file-2', permissionId: 'perm-2' },
                    ],
                    namesFileId: 'names-col-9',
                  },
                ],
              }
            : { cleared: true },
      })
    );
    const { driveService, deletePermission, trashFile } = makeDriveService();

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);

    expect(deletePermission).toHaveBeenCalledTimes(1);
    expect(deletePermission).toHaveBeenCalledWith('file-2', 'perm-2');
    expect(trashFile).toHaveBeenCalledWith('names-col-9');
    expect(cleanupCalls.handler).toHaveBeenCalledWith({
      op: 'clear',
      id: 'shared_collections-col-9',
    });
    expect(firestore.deleteDoc).not.toHaveBeenCalled();
  });

  it('keeps a cleanup record when its revoke fails', async () => {
    setCleanupMarker(true);
    (
      paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue([]);
    cleanupCalls.handler.mockImplementation((req: unknown) =>
      Promise.resolve({
        data:
          (req as { op: string }).op === 'list'
            ? {
                records: [
                  {
                    id: 'shared_boards-b-1',
                    shareId: 'b-1',
                    driveGrants: [{ fileId: 'file-3', permissionId: 'perm-3' }],
                  },
                ],
              }
            : { cleared: true },
      })
    );
    const { driveService, deletePermission } = makeDriveService();
    deletePermission.mockRejectedValueOnce(new Error('Drive 500'));
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      reconcileExpiredSubShares('teacher-1', driveService, HOST)
    ).rejects.toThrow('partial failure');
    error.mockRestore();
    warn.mockRestore();

    expect(cleanupCalls.handler).not.toHaveBeenCalledWith(
      expect.objectContaining({ op: 'clear' })
    );
  });

  it('still reconciles shares when the cleanup records cannot be loaded', async () => {
    setCleanupMarker(true);
    const expired = makeShareSnap({
      id: 'expired-1',
      expiresAt: Date.now() - 1000,
      driveGrants: [{ email: 's@x', fileId: 'file-1', permissionId: 'perm-1' }],
    });
    (paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([expired])
      .mockResolvedValueOnce([]);
    cleanupCalls.handler.mockImplementation(() =>
      Promise.reject(new Error('not-found'))
    );
    const { driveService, deletePermission } = makeDriveService();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await reconcileExpiredSubShares('teacher-1', driveService, HOST);
    warn.mockRestore();

    expect(deletePermission).toHaveBeenCalledWith('file-1', 'perm-1');
    expect(firestore.deleteDoc).toHaveBeenCalledTimes(1);
  });

  it('honours the once-per-session guard for a given uid', async () => {
    window.sessionStorage.setItem('spart_sub_reconcile_teacher-1', '1');
    (
      paging.readAllDocsPaged as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue([]);

    renderHook(() =>
      useReconcileExpiredSubShares({
        uid: 'teacher-1',
        email: HOST,
        driveService: makeDriveService().driveService,
      })
    );

    await Promise.resolve();
    expect(paging.readAllDocsPaged).not.toHaveBeenCalled();
  });
});
