import { useEffect, useState } from 'react';
import { collection, getCountFromServer, getDocs } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { StandardBenchmark } from '@/types';
import { loadOptionalChunk } from '@/utils/chunkLoadError';
import { STANDARD_SETS, toBenchmarkDoc } from '@/utils/standardsCatalog';
import { normalizeStandardCode } from '@/utils/standardsInText';

const CATALOG_COLLECTION = 'standards_catalog';

export interface BenchmarkFilter {
  query: string;
  grade?: string;
  set?: string;
}

export function filterBenchmarks(
  benchmarks: StandardBenchmark[],
  filter: BenchmarkFilter
): StandardBenchmark[] {
  const terms = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return benchmarks.filter((b) => {
    if (filter.grade && b.grade !== filter.grade) return false;
    if (filter.set && b.set !== filter.set) return false;
    return terms.every((term) => b.searchText.includes(term));
  });
}

const byCode = (a: StandardBenchmark, b: StandardBenchmark) =>
  a.code.localeCompare(b.code, undefined, { numeric: true });

const byIdLikeFirestore = (a: StandardBenchmark, b: StandardBenchmark) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

async function readCatalogFromFirestore(): Promise<StandardBenchmark[]> {
  const snap = await getDocs(collection(db, CATALOG_COLLECTION));
  const list: StandardBenchmark[] = [];
  snap.forEach((d) => {
    const data = d.data() as Omit<StandardBenchmark, 'id'>;
    if (typeof data.code === 'string' && typeof data.text === 'string') {
      list.push({ ...data, id: d.id });
    }
  });
  return list.sort(byCode);
}

async function readBundledCatalogIfFullySeeded(): Promise<
  StandardBenchmark[] | null
> {
  try {
    const [seeded, files] = await Promise.all([
      getCountFromServer(collection(db, CATALOG_COLLECTION)),
      loadOptionalChunk(() =>
        Promise.all(STANDARD_SETS.map((entry) => entry.load()))
      ),
    ]);
    const rows = files.flatMap((file) => file.benchmarks);
    if (rows.length === 0 || seeded.data().count !== rows.length) return null;
    return rows.map(toBenchmarkDoc).sort(byIdLikeFirestore).sort(byCode);
  } catch {
    return null;
  }
}

let catalogPromise: Promise<StandardBenchmark[]> | null = null;

export function loadCatalog(): Promise<StandardBenchmark[]> {
  catalogPromise ??= readBundledCatalogIfFullySeeded()
    .then((bundled) => bundled ?? readCatalogFromFirestore())
    .then((list) => {
      if (list.length === 0) catalogPromise = null;
      return list;
    })
    .catch((err: unknown) => {
      catalogPromise = null;
      throw err;
    });
  return catalogPromise;
}

export const loadCatalogCodes = async (): Promise<ReadonlySet<string>> =>
  new Set((await loadCatalog()).map((b) => normalizeStandardCode(b.code)));

interface UseStandardsCatalogResult {
  benchmarks: StandardBenchmark[];
  loading: boolean;
  error: Error | null;
}

const EMPTY: StandardBenchmark[] = [];

export function useStandardsCatalog(): UseStandardsCatalogResult {
  const [benchmarks, setBenchmarks] = useState<StandardBenchmark[]>(EMPTY);
  const [loading, setLoading] = useState(!isAuthBypass);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (isAuthBypass) return;
    let cancelled = false;
    loadCatalog()
      .then((list) => {
        if (cancelled) return;
        setBenchmarks(list);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err : new Error(String(err)));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { benchmarks, loading, error };
}
