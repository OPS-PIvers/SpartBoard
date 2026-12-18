import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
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

let pseudonymCacheOwnerUid: string | null = null;
let pseudonymCache: Map<string, Promise<string>> = new Map();

export function getCachedPseudonym(
  sessionId: string,
  pseudonymUid: string
): Promise<string> {
  if (pseudonymCacheOwnerUid !== pseudonymUid) {
    pseudonymCache = new Map();
    pseudonymCacheOwnerUid = pseudonymUid;
  }
  const cached = pseudonymCache.get(sessionId);
  if (cached) return cached;

  const callable = httpsCallable<
    { assignmentId: string },
    { pseudonym?: string }
  >(functions, 'getAssignmentPseudonymV1');

  const promise = callable({ assignmentId: sessionId }).then((res) => {
    const p = res.data?.pseudonym;
    if (typeof p !== 'string' || p.length === 0) {
      throw new Error('Pseudonym missing from callable response.');
    }
    return p;
  });

  pseudonymCache.set(sessionId, promise);
  promise.catch(() => {
    if (pseudonymCache.get(sessionId) === promise) {
      pseudonymCache.delete(sessionId);
    }
  });
  return promise;
}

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
  const snap = await getDoc(
    doc(
      db,
      KIND_CONFIG[assignment.kind].collectionName,
      assignment.sessionId,
      sub,
      docId
    )
  );
  return snap.exists() ? snap.data() : null;
}
