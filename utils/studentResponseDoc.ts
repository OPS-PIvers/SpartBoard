import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { FC_RECEIPTS_COLLECTION } from '@/utils/flashcardSessionContent';
import { isPermissionDenied } from '@/utils/firestoreErrors';
import { getCachedPseudonym } from '@/utils/assignmentPseudonym';
import { readOwnMiniAppSubmission } from '@/utils/miniAppResults';
import {
  KIND_CONFIG,
  type AssignmentSummary,
} from '@/hooks/useStudentAssignments';

export type DocIdStrategy = 'auth-uid' | 'assignment-pseudonym' | 'none';

export const DOC_ID_STRATEGY: Record<AssignmentSummary['kind'], DocIdStrategy> =
  {
    quiz: 'auth-uid',
    'video-activity': 'auth-uid',
    'guided-learning': 'auth-uid',
    'mini-app': 'assignment-pseudonym',
    'activity-wall': 'none',
    flashcards: 'auth-uid',
    projects: 'none',
    writing: 'auth-uid',
  };

export const RESPONSE_SUBCOLLECTION: Record<
  AssignmentSummary['kind'],
  string | null
> = {
  quiz: 'responses',
  'video-activity': 'responses',
  'guided-learning': 'responses',
  'mini-app': 'submissions',
  'activity-wall': 'submissions',
  flashcards: 'progress',
  projects: null,
  writing: 'responses',
};

export const OVERRIDE_KINDS: ReadonlySet<AssignmentSummary['kind']> = new Set([
  'quiz',
  'video-activity',
  'guided-learning',
  'flashcards',
]);

export function hasResponseDoc(kind: AssignmentSummary['kind']): boolean {
  return (
    RESPONSE_SUBCOLLECTION[kind] !== null && DOC_ID_STRATEGY[kind] !== 'none'
  );
}

export function readsTurnIn(
  a: Pick<AssignmentSummary, 'kind' | 'studentSubmit'>
): boolean {
  return (
    hasResponseDoc(a.kind) ||
    (a.kind === 'projects' && a.studentSubmit === true)
  );
}

export async function readStudentResponseDoc(
  assignment: Pick<AssignmentSummary, 'kind' | 'sessionId'>,
  pseudonymUid: string
): Promise<Record<string, unknown> | null> {
  if (assignment.kind === 'projects') {
    const snap = await getDocs(
      query(
        collection(db, 'project_runs', assignment.sessionId, 'groups'),
        where('memberUids', 'array-contains', pseudonymUid),
        limit(1)
      )
    );
    return snap.empty ? null : snap.docs[0].data();
  }
  const sub = RESPONSE_SUBCOLLECTION[assignment.kind];
  const strategy = DOC_ID_STRATEGY[assignment.kind];
  if (!sub || strategy === 'none') return null;
  const docId =
    strategy === 'assignment-pseudonym'
      ? await getCachedPseudonym(assignment.sessionId, pseudonymUid)
      : pseudonymUid;
  if (assignment.kind === 'mini-app')
    return readOwnMiniAppSubmission(assignment.sessionId, docId);
  const read = async (subcollection: string) => {
    const snap = await getDoc(
      doc(
        db,
        KIND_CONFIG[assignment.kind].collectionName,
        assignment.sessionId,
        subcollection,
        docId
      )
    );
    return snap.exists() ? snap.data() : null;
  };
  if (assignment.kind !== 'flashcards') return read(sub);
  try {
    return await read(sub);
  } catch (err) {
    if (!isPermissionDenied(err)) throw err;
    const receipt = await read(FC_RECEIPTS_COLLECTION);
    if (typeof receipt?.submittedAt !== 'number') throw err;
    return receipt;
  }
}
