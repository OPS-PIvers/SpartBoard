import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { StudentAssignmentPointer } from '@/types';
import { logError } from '@/utils/logError';
import { isForeignPointer } from '@/functions/src/shared/pointerOwnership';

export function useStudentAssignmentPointer(
  studentUid: string | null | undefined,
  assignmentId: string | null | undefined,
  enabled = true,
  expected: {
    sessionId?: string | null;
    teacherUid?: string | null;
    kind?: StudentAssignmentPointer['kind'];
  } = {}
): StudentAssignmentPointer | null | undefined {
  const [pointer, setPointer] = useState<
    StudentAssignmentPointer | null | undefined
  >(undefined);
  const active = enabled && !!studentUid && !!assignmentId;
  const identity = `${active}#${studentUid ?? ''}#${assignmentId ?? ''}`;
  const [seenIdentity, setSeenIdentity] = useState(identity);
  if (seenIdentity !== identity) {
    setSeenIdentity(identity);
    setPointer(undefined);
  }

  useEffect(() => {
    if (!enabled || !studentUid || !assignmentId) return;
    const ref = doc(
      db,
      'student_assignments',
      studentUid,
      'items',
      assignmentId
    );
    const unsubscribe = onSnapshot(
      ref,
      (snap) => {
        setPointer(
          snap.exists() ? (snap.data() as StudentAssignmentPointer) : null
        );
      },
      (err) => {
        logError('[useStudentAssignmentPointer] snapshot failed', err);
        setPointer(null);
      }
    );
    return unsubscribe;
  }, [enabled, studentUid, assignmentId]);

  if (!active) return null;
  return isForeignPointer(pointer, expected) ? null : pointer;
}
