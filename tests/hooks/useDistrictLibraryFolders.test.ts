import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  txGet: vi.fn(),
  txSet: vi.fn(),
  txUpdate: vi.fn(),
  batchSet: vi.fn(),
  batchCommit: vi.fn(),
  setDoc: vi.fn(),
  itemGone: new Set<string>(),
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  deleteField: () => '__delete__',
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  onSnapshot: vi.fn(),
  setDoc: h.setDoc,
  writeBatch: () => ({ set: h.batchSet, commit: h.batchCommit }),
  runTransaction: (
    _db: unknown,
    fn: (tx: unknown) => Promise<unknown>
  ): Promise<unknown> => fn({ get: h.txGet, set: h.txSet, update: h.txUpdate }),
}));

const {
  renameDistrictFolder,
  moveDistrictFolder,
  deleteDistrictFolder,
  saveDistrictFolderAudience,
  repairDistrictFolderAudiences,
  FolderAudienceError,
} = await import('@/hooks/useDistrictLibraryFolders');

const everyone = {
  everyone: true,
  targetBuildings: [],
  targetGrades: [],
  targetEmails: [],
  gradeBuildings: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  h.itemGone.clear();
  h.batchCommit.mockResolvedValue(undefined);
  h.txGet.mockImplementation((ref: { path: string }) => {
    if (ref.path.endsWith('/folders')) {
      return Promise.resolve({
        exists: () => true,
        data: () => ({ folders: { f1: { name: 'One', parentId: null } } }),
      });
    }
    const id = ref.path.split('/').pop() ?? '';
    return Promise.resolve({
      exists: () => !h.itemGone.has(id),
      data: () => ({ id, status: 'published', kind: 'bank' }),
    });
  });
});

describe('district folder writes', () => {
  it('renames only a folder that still exists', async () => {
    await renameDistrictFolder('f1', ' New ');
    expect(h.txSet).toHaveBeenCalledTimes(1);
    h.txSet.mockClear();
    await expect(renameDistrictFolder('gone', 'x')).rejects.toThrow(
      'no longer exists'
    );
    expect(h.txSet).not.toHaveBeenCalled();
  });

  it('moves only a folder that still exists', async () => {
    const ctx = { folders: {}, audiences: {}, items: [], uid: 'u' };
    await expect(moveDistrictFolder('gone', null, ctx)).rejects.toThrow(
      'no longer exists'
    );
    expect(h.txSet).not.toHaveBeenCalled();
  });

  it('refuses a move into a parent another admin deleted', async () => {
    const ctx = { folders: {}, audiences: {}, items: [], uid: 'u' };
    await expect(moveDistrictFolder('f1', 'gone', ctx)).rejects.toThrow(
      'no longer exists'
    );
    expect(h.txSet).not.toHaveBeenCalled();
  });

  it('deletes the folder and its audience in one batch', async () => {
    await deleteDistrictFolder(
      { f1: { name: 'One', parentId: null, order: 0 } },
      [],
      'f1'
    );
    expect(h.batchSet).toHaveBeenCalledTimes(2);
    expect(h.batchCommit).toHaveBeenCalledTimes(1);
    expect(h.setDoc).not.toHaveBeenCalled();
  });

  it('keeps giving the audience to the rest when one item fails', async () => {
    h.itemGone.add('i1');
    const item = (id: string) => ({
      id,
      kind: 'bank',
      folderId: 'f1',
      everyone: false,
      targetBuildings: [],
      targetGrades: [],
      targetEmails: [],
      gradeBuildings: [],
    });
    await expect(
      saveDistrictFolderAudience('f1', everyone, [], {
        folders: { f1: { name: 'One', parentId: null, order: 0 } },
        audiences: {},
        items: [item('i1'), item('i2')] as never,
        uid: 'u',
      })
    ).rejects.toThrow('no longer in the library');
    expect(h.txUpdate).toHaveBeenCalledTimes(1);
  });

  it('repairs only the listed items that still differ from their folder', async () => {
    const item = (id: string, over: Record<string, unknown> = {}) => ({
      id,
      kind: 'bank',
      status: 'published',
      folderId: 'f1',
      everyone: false,
      targetBuildings: [],
      targetGrades: [],
      targetEmails: [],
      gradeBuildings: [],
      ...over,
    });
    const folders = {
      f1: { name: 'One', parentId: null, order: 0 },
      f2: { name: 'Two', parentId: null, order: 1 },
    };
    await repairDistrictFolderAudiences(['stale', 'own', 'draft', 'other'], {
      folders,
      audiences: { f1: everyone },
      items: [
        item('stale'),
        item('own', { ownTargeting: true }),
        item('draft', { status: 'draft', everyone: true }),
        item('other', { folderId: 'f2' }),
        item('unlisted'),
      ] as never,
      uid: 'u',
    });
    const written = h.txUpdate.mock.calls.map((call: unknown[]) =>
      String((call[0] as { path: string }).path)
        .split('/')
        .pop()
    );
    expect(written).toEqual(['stale']);
  });

  it('reports every item a folder access save could not update', async () => {
    h.itemGone.add('i1');
    h.itemGone.add('i3');
    const item = (id: string) => ({
      id,
      kind: 'bank',
      folderId: 'f1',
      everyone: false,
      targetBuildings: [],
      targetGrades: [],
      targetEmails: [],
      gradeBuildings: [],
    });
    const err = await saveDistrictFolderAudience('f1', everyone, [], {
      folders: { f1: { name: 'One', parentId: null, order: 0 } },
      audiences: {},
      items: [item('i1'), item('i2'), item('i3')] as never,
      uid: 'u',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FolderAudienceError);
    expect(
      h.txUpdate.mock.calls.map((call: unknown[]) =>
        String((call[0] as { path: string }).path)
          .split('/')
          .pop()
      )
    ).toEqual(['i2']);
    expect((err as InstanceType<typeof FolderAudienceError>).failedIds).toEqual(
      ['i1', 'i3']
    );
  });
});
