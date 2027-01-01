import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Ref = { path: string; filters?: unknown[] };
type Item = { id: string; orgId?: string; updatedAt: number };

const h = vi.hoisted(() => ({
  orgId: 'orono',
  listened: [] as { path: string; filters?: unknown[] }[],
  items: [] as { id: string; orgId?: string; updatedAt: number }[],
  txSet: vi.fn(),
  txDelete: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  storage: {},
  auth: {
    currentUser: {
      getIdTokenResult: () => Promise.resolve({ claims: { orgId: h.orgId } }),
    },
  },
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/storage', () => ({
  ref: vi.fn(),
  uploadBytes: vi.fn(),
  getDownloadURL: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ path }),
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  query: (base: Ref, ...filters: unknown[]) => ({ ...base, filters }),
  where: (...filter: unknown[]) => filter,
  deleteField: () => '__delete__',
  getDoc: () => Promise.resolve({ exists: () => false }),
  onSnapshot: (ref: Ref, next: (snap: unknown) => void) => {
    h.listened.push(ref);
    next({ docs: h.items.map((item: Item) => ({ data: () => item })) });
    return vi.fn();
  },
  runTransaction: (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      get: () => Promise.resolve({ exists: () => false }),
      set: h.txSet,
      delete: h.txDelete,
      update: vi.fn(),
    }),
}));

const {
  deleteDistrictLibraryItem,
  publishDistrictPackage,
  useDistrictLibraryItems,
} = await import('@/hooks/useDistrictLibraryAdmin');

const listItems = async () => {
  const hook = renderHook(() => useDistrictLibraryItems(true));
  await act(() => new Promise<void>((r) => setTimeout(r, 0)));
  return hook.result.current.items.map((item) => item.id);
};

const entry = {
  id: 'bank-1',
  kind: 'questionBank',
  title: 'Bank',
  pictures: [],
};
const publish = () =>
  publishDistrictPackage(
    {
      contents: {
        manifest: { title: 'Pack', entries: [entry] },
        files: { 'bank-1': { id: 'bank-1', title: 'Bank', questions: [] } },
      },
      picture: vi.fn(),
    } as never,
    'admin-uid'
  );
const written = (path: string) =>
  h.txSet.mock.calls.find((call: unknown[]) => (call[0] as Ref).path === path);

beforeEach(() => {
  vi.clearAllMocks();
  h.orgId = 'orono';
  h.listened.length = 0;
  h.items = [];
});

describe('the District library stays inside its admin’s district', () => {
  it('lists Orono with no filter and drops another district’s items', async () => {
    h.items = [
      { id: 'old', updatedAt: 1 },
      { id: 'theirs', orgId: 'lakeview', updatedAt: 3 },
      { id: 'new', orgId: 'orono', updatedAt: 2 },
    ];
    expect(await listItems()).toEqual(['new', 'old']);
    expect(h.listened).toEqual([{ path: 'district_library' }]);
  });

  it('lists another district with a filter on its own district', async () => {
    h.orgId = 'lakeview';
    h.items = [{ id: 'theirs', orgId: 'lakeview', updatedAt: 3 }];
    expect(await listItems()).toEqual(['theirs']);
    expect(h.listened[0].filters).toEqual([['orgId', '==', 'lakeview']]);
  });

  it('stamps a new item with its admin’s district', async () => {
    await publish();
    expect(written('district_library/bank-1')?.[1]).toMatchObject({
      orgId: 'orono',
    });
    h.txSet.mockClear();
    h.orgId = 'lakeview';
    await publish();
    expect(written('district_library/bank-1')?.[1]).toMatchObject({
      orgId: 'lakeview',
    });
  });

  it('stamps a bank’s content with its district only outside Orono', async () => {
    const content = () =>
      h.txSet.mock.calls
        .filter((call: unknown[]) =>
          (call[0] as Ref).path.startsWith('synced_question_banks/')
        )
        .map((call: unknown[]) => call[1]);
    await publish();
    expect(content()).toHaveLength(1);
    expect(content()[0]).not.toHaveProperty('orgId');
    h.txSet.mockClear();
    h.orgId = 'lakeview';
    await publish();
    expect(content()).toEqual([
      expect.objectContaining({ orgId: 'lakeview', districtItemId: 'bank-1' }),
    ]);
  });

  it('writes each district’s own index doc', async () => {
    await deleteDistrictLibraryItem('bank-1');
    expect(written('district_library_index/published')).toBeDefined();
    h.orgId = 'lakeview';
    await deleteDistrictLibraryItem('bank-1');
    expect(written('district_library_index/published__lakeview')).toBeDefined();
  });
});
