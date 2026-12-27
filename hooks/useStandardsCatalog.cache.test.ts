import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

const getDocs = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const getCountFromServer = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  getCountFromServer: (...args: unknown[]): Promise<unknown> =>
    getCountFromServer(...args),
  getDocs: (...args: unknown[]): Promise<unknown> => getDocs(...args),
}));

import { STANDARD_SETS, toBenchmarkDoc } from '@/utils/standardsCatalog';
import { useStandardsCatalog } from './useStandardsCatalog';

const snapOf = (
  docs: Array<{ id: string; data: Record<string, unknown> }>
) => ({
  forEach: (cb: (d: { id: string; data: () => unknown }) => void) =>
    docs.forEach((d) => cb({ id: d.id, data: () => d.data })),
});

const countOf = (count: number) => ({ data: () => ({ count }) });

const bench = {
  id: 'mn:1.1.1.1',
  data: { code: '1.1.1.1', text: 'Read', searchText: '1.1.1.1 read' },
};

describe('useStandardsCatalog caching', () => {
  beforeEach(() => {
    getDocs.mockReset();
    getCountFromServer.mockReset();
  });

  it('refetches after an empty result but caches a populated one', async () => {
    getCountFromServer.mockResolvedValueOnce(countOf(0));
    getDocs.mockResolvedValueOnce(snapOf([]));
    const first = renderHook(() => useStandardsCatalog());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(first.result.current.benchmarks).toEqual([]);
    first.unmount();

    getCountFromServer.mockResolvedValueOnce(countOf(1));
    getDocs.mockResolvedValueOnce(snapOf([bench]));
    const second = renderHook(() => useStandardsCatalog());
    await waitFor(() =>
      expect(second.result.current.benchmarks).toHaveLength(1)
    );
    second.unmount();

    const third = renderHook(() => useStandardsCatalog());
    await waitFor(() => expect(third.result.current.loading).toBe(false));
    expect(third.result.current.benchmarks).toHaveLength(1);
    expect(getDocs).toHaveBeenCalledTimes(2);
  });
});

describe('loadCatalog source', () => {
  const freshLoadCatalog = async () => {
    vi.resetModules();
    return (await import('./useStandardsCatalog')).loadCatalog;
  };

  const seededDocsInIdOrder = async () => {
    const files = await Promise.all(STANDARD_SETS.map((s) => s.load()));
    return files
      .flatMap((file) => file.benchmarks.map(toBenchmarkDoc))
      .sort((a, b) => Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)))
      .map((data) => ({ id: data.id, data: { ...data } }));
  };

  beforeEach(() => {
    getDocs.mockReset();
    getCountFromServer.mockReset();
  });

  afterEach(() => vi.restoreAllMocks());

  it('reads no documents when every bundled row is seeded, and returns exactly what Firestore would', async () => {
    const docs = await seededDocsInIdOrder();
    expect(new Set(docs.map((d) => d.id)).size).toBe(docs.length);
    getDocs.mockResolvedValue(snapOf(docs));

    getCountFromServer.mockResolvedValueOnce(countOf(docs.length));
    const loadBundled = await freshLoadCatalog();
    const bundled = await loadBundled();
    await loadBundled();
    expect(getDocs).not.toHaveBeenCalled();
    expect(getCountFromServer).toHaveBeenCalledTimes(1);

    getCountFromServer.mockRejectedValueOnce(new Error('no count'));
    const fromFirestore = await (await freshLoadCatalog())();
    expect(getDocs).toHaveBeenCalledTimes(1);

    expect(fromFirestore).toHaveLength(docs.length);
    expect(bundled).toEqual(fromFirestore);
  });

  it.each([
    ['partly seeded', -1],
    ['holding extra documents', 1],
  ])('reads Firestore when the catalog is %s', async (_label, offset) => {
    const total = (await seededDocsInIdOrder()).length;
    getCountFromServer.mockResolvedValueOnce(countOf(total + offset));
    getDocs.mockResolvedValueOnce(snapOf([bench]));
    const list = await (await freshLoadCatalog())();
    expect(list).toEqual([{ ...bench.data, id: bench.id }]);
  });

  it('reads Firestore without a page reload when a standards file is missing', async () => {
    const loadCatalog = await freshLoadCatalog();
    const { STANDARD_SETS: sets } = await import('@/utils/standardsCatalog');
    const chunkError = await import('@/utils/chunkLoadError');
    let treatedAsOptional = false;
    vi.spyOn(sets[0], 'load').mockImplementation(() => {
      treatedAsOptional = chunkError.isLoadingOptionalChunk();
      return Promise.reject(
        new TypeError('Failed to fetch dynamically imported module')
      );
    });
    getCountFromServer.mockResolvedValueOnce(countOf(1));
    getDocs.mockResolvedValueOnce(snapOf([bench]));
    await expect(loadCatalog()).resolves.toHaveLength(1);
    expect(treatedAsOptional).toBe(true);
  });

  it('never reloads the page when several files fail at different times', async () => {
    const loadCatalog = await freshLoadCatalog();
    const { STANDARD_SETS: sets } = await import('@/utils/standardsCatalog');
    const chunkError = await import('@/utils/chunkLoadError');
    const prevented: boolean[] = [];
    sets.forEach((set, i) => {
      vi.spyOn(set, 'load').mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, i * 5));
        const preloadError = new Event('vite:preloadError', {
          cancelable: true,
        });
        chunkError.handlePreloadError(preloadError);
        prevented.push(preloadError.defaultPrevented);
        throw new TypeError('Failed to fetch dynamically imported module');
      });
    });
    getCountFromServer.mockResolvedValueOnce(countOf(1));
    getDocs.mockResolvedValueOnce(snapOf([bench]));
    await expect(loadCatalog()).resolves.toHaveLength(1);
    await vi.waitFor(() => expect(prevented).toHaveLength(sets.length));
    expect(prevented).toEqual(sets.map(() => false));
  });

  it('surfaces the Firestore error when both reads are refused, then retries', async () => {
    const denied = new Error('permission-denied');
    getCountFromServer.mockRejectedValue(new Error('count refused'));
    getDocs.mockRejectedValueOnce(denied);
    const loadCatalog = await freshLoadCatalog();
    await expect(loadCatalog()).rejects.toBe(denied);

    getDocs.mockResolvedValueOnce(snapOf([bench]));
    await expect(loadCatalog()).resolves.toHaveLength(1);
  });
});
