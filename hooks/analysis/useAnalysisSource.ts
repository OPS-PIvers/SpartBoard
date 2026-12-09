import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  docsOf,
  useDistrictScale,
  useGradingPeriods,
  useKeyedListener,
} from '@/hooks/gradebook/gradebookListeners';
import {
  GRADEBOOK_COLLECTIONS,
  type GradebookColumnConfig,
  type GradebookMark,
  type GradeIndexRow,
  type GradingPeriod,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';

export interface AnalysisSource {
  status: 'loading' | 'ready' | 'error';
  rows: GradeIndexRow[];
  marks: GradebookMark[];
  configs: GradebookColumnConfig[];
  periods: GradingPeriod[];
  scale: ProficiencyScale;
}

function useOwned<T>(uid: string | null, coll: string) {
  return useKeyedListener<T[]>(uid ? `${coll}|${uid}` : '', (set, fail) =>
    onSnapshot(
      query(collection(db, coll), where('ownerUid', '==', uid)),
      (snap) => set(docsOf<T>(snap)),
      fail
    )
  );
}

/** Every score-index row, mark and column tag the teacher owns, across all their Classes (ANALYSIS.md D8). */
export function useAnalysisSource(
  uid: string | null,
  orgId: string | null,
  buildingIds: readonly string[]
): AnalysisSource {
  const rows = useOwned<GradeIndexRow>(uid, GRADEBOOK_COLLECTIONS.index);
  const marks = useOwned<GradebookMark>(uid, GRADEBOOK_COLLECTIONS.marks);
  const configs = useOwned<GradebookColumnConfig>(
    uid,
    GRADEBOOK_COLLECTIONS.columns
  );
  const periods = useGradingPeriods(orgId, buildingIds);
  const scale = useDistrictScale(!!uid);

  const error = rows.error || marks.error || configs.error;
  const loaded = rows.loaded && marks.loaded && configs.loaded;
  return {
    status: error ? 'error' : loaded ? 'ready' : 'loading',
    rows: rows.value ?? [],
    marks: marks.value ?? [],
    configs: configs.value ?? [],
    periods,
    scale,
  };
}
