import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import {
  DEFAULT_PROFICIENCY_SCALE,
  GRADEBOOK_COLLECTIONS,
  parseScale,
  type StudentGradesDoc,
} from '@/functions/src/shared/gradebookCore';
import type { StudentGradesData } from '@/utils/gradebook/studentGrades';

export type StudentGradesState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: StudentGradesData };

const EMPTY: StudentGradesData = {
  entries: {},
  standards: null,
  scale: DEFAULT_PROFICIENCY_SCALE,
};

interface Snapshot {
  key: string;
  state: StudentGradesState;
}

export function useStudentGrades(
  studentUid: string | null,
  classId: string | null,
  active: boolean
): StudentGradesState {
  const key = `${studentUid ?? ''}/${classId ?? ''}`;
  const [snap, setSnap] = useState<Snapshot | null>(null);
  useEffect(() => {
    if (!active || !studentUid || !classId || isAuthBypass) return;
    return onSnapshot(
      doc(
        db,
        GRADEBOOK_COLLECTIONS.studentGrades,
        studentUid,
        GRADEBOOK_COLLECTIONS.studentClasses,
        classId
      ),
      (s) => {
        const d = s.data() as Partial<StudentGradesDoc> | undefined;
        setSnap({
          key,
          state: {
            status: 'ready',
            data: d
              ? {
                  entries: d.entries ?? {},
                  standards: d.standards ?? null,
                  scale:
                    parseScale(
                      d.levels
                        ? { levels: d.levels }
                        : { ...d.cutoffs, levelNames: d.levelNames }
                    ) ?? EMPTY.scale,
                }
              : EMPTY,
          },
        });
      },
      () => setSnap({ key, state: { status: 'error' } })
    );
  }, [active, studentUid, classId, key]);
  if (isAuthBypass) return { status: 'ready', data: EMPTY };
  return snap?.key === key ? snap.state : { status: 'loading' };
}
