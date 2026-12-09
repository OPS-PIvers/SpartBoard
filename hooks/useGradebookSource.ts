import {
  collection,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  docsOf,
  useGradingPeriods,
  useKeyedListener,
} from '@/hooks/gradebook/gradebookListeners';
import {
  GRADEBOOK_COLLECTIONS,
  gradebookDocId,
  type GradebookClassStateDoc,
  type GradebookColumnConfig,
  type GradebookHistoryEntry,
  type GradebookMark,
  type GradebookSettingsBody,
  type GradeIndexRow,
  type GradingPeriod,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';
import { GRADEBOOK_MARK_BATCH } from '@/utils/gradebook/gradebookModel';

export type GradebookHistoryDraft = Omit<
  GradebookHistoryEntry,
  'ownerUid' | 'byUid' | 'batchId'
>;

export interface GradebookMarkSave {
  mark: GradebookMark;
  history: GradebookHistoryDraft[];
}

export type GradebookClassStatePatch = Partial<
  Pick<
    GradebookClassStateDoc,
    'sort' | 'nameFormat' | 'cellFormat' | 'configRef' | 'cardLayouts'
  >
>;

/** Everything the gradebook reads and writes for one class; Firestore here, fixtures in the dev harness. */
export interface GradebookSource {
  status: 'loading' | 'ready' | 'error';
  rows: GradeIndexRow[];
  marks: GradebookMark[];
  columnConfigs: GradebookColumnConfig[];
  classState: GradebookClassStateDoc | null;
  settings: GradebookSettingsBody;
  scale: ProficiencyScale;
  periods: GradingPeriod[];
  saveMarks: (
    saves: GradebookMarkSave[],
    batchId: string | null
  ) => Promise<void>;
  saveColumn: (config: GradebookColumnConfig) => Promise<void>;
  saveClassState: (patch: GradebookClassStatePatch) => Promise<void>;
}

export { newColumnConfig } from '@/utils/gradebook/gradebookCore';

/** Firestore reads and writes for one gradebook class (D9, D10, D16, D18). */
export function useGradebookSource(
  uid: string | null,
  rosterId: string | null,
  orgId: string | null,
  buildingIds: readonly string[],
  resolved: {
    settings: GradebookSettingsBody;
    scale: ProficiencyScale;
    loading: boolean;
  }
): GradebookSource {
  const { settings, scale } = resolved;
  const classKey = uid && rosterId ? `${uid}|${rosterId}` : '';
  const userKey = uid ?? '';

  const rows = useKeyedListener<GradeIndexRow[]>(classKey, (set, fail) =>
    onSnapshot(
      query(
        collection(db, GRADEBOOK_COLLECTIONS.index),
        where('ownerUid', '==', uid),
        where('rosterIds', 'array-contains', rosterId)
      ),
      (snap) => set(docsOf<GradeIndexRow>(snap)),
      fail
    )
  );
  const marks = useKeyedListener<GradebookMark[]>(classKey, (set, fail) =>
    onSnapshot(
      query(
        collection(db, GRADEBOOK_COLLECTIONS.marks),
        where('ownerUid', '==', uid),
        where('rosterIds', 'array-contains', rosterId)
      ),
      (snap) => set(docsOf<GradebookMark>(snap)),
      fail
    )
  );
  const columns = useKeyedListener<GradebookColumnConfig[]>(
    userKey,
    (set, fail) =>
      onSnapshot(
        query(
          collection(db, GRADEBOOK_COLLECTIONS.columns),
          where('ownerUid', '==', uid)
        ),
        (snap) => set(docsOf<GradebookColumnConfig>(snap)),
        fail
      )
  );
  const classState = useKeyedListener<GradebookClassStateDoc | null>(
    classKey,
    (set, fail) =>
      onSnapshot(
        doc(
          db,
          'users',
          uid ?? '',
          GRADEBOOK_COLLECTIONS.userClasses,
          rosterId ?? ''
        ),
        (snap) =>
          set(snap.exists() ? (snap.data() as GradebookClassStateDoc) : null),
        fail
      )
  );

  const periods = useGradingPeriods(orgId, buildingIds);

  const error = rows.error || marks.error;
  const loading =
    !rows.loaded ||
    !marks.loaded ||
    !columns.loaded ||
    !classState.loaded ||
    resolved.loading;

  return {
    status: error ? 'error' : loading ? 'loading' : 'ready',
    rows: rows.value ?? [],
    marks: marks.value ?? [],
    columnConfigs: columns.value ?? [],
    classState: classState.value ?? null,
    settings,
    scale,
    periods,
    saveMarks: async (saves, batchId) => {
      if (!uid) return;
      // A history create reads its mark with getAfter, so each mark and its history share a batch.
      for (let i = 0; i < saves.length; i += GRADEBOOK_MARK_BATCH) {
        const batch = writeBatch(db);
        for (const s of saves.slice(i, i + GRADEBOOK_MARK_BATCH)) {
          const id = gradebookDocId(s.mark.sessionId, s.mark.studentUid);
          const markRef = doc(db, GRADEBOOK_COLLECTIONS.marks, id);
          batch.set(markRef, s.mark);
          for (const h of s.history) {
            batch.set(doc(collection(markRef, GRADEBOOK_COLLECTIONS.history)), {
              ...h,
              ownerUid: uid,
              byUid: uid,
              batchId,
            });
          }
        }
        await batch.commit();
      }
    },
    saveColumn: async (cfg) => {
      if (!uid) return;
      await setDoc(doc(db, GRADEBOOK_COLLECTIONS.columns, cfg.sessionId), cfg);
    },
    saveClassState: async (patch) => {
      if (!uid || !rosterId) return;
      await setDoc(
        doc(db, 'users', uid, GRADEBOOK_COLLECTIONS.userClasses, rosterId),
        {
          ...patch,
          rosterId,
          ownerUid: uid,
          editorUids: [],
          updatedAt: Date.now(),
        },
        { merge: true }
      );
    },
  };
}
