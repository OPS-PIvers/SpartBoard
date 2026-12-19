import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { STUDENT_PSEUDONYM_HMAC_SECRET } from './secrets';
import {
  STUDENT_ASSIGNMENTS_ROOT,
  STUDENT_ASSIGNMENT_ITEMS,
  type AssignmentKind,
  pointerRefsFromAssignment,
  targetRefsFromAssignment,
  uidForRef,
  type StudentTargetRef,
} from './studentAssignmentTargets';

const BATCH_OP_LIMIT = 400;

export { targetRefsFromAssignment, pointerRefsFromAssignment };

export async function deletePointersForAssignment(
  db: admin.firestore.Firestore,
  assignmentId: string,
  refs: readonly StudentTargetRef[],
  hmacSecret: string,
  ownerUid: string,
  kind?: AssignmentKind
): Promise<number> {
  if (refs.length === 0 || !ownerUid) return 0;
  const uids = [...new Set(refs.map((ref) => uidForRef(ref, hmacSecret)))];
  let removed = 0;
  for (let i = 0; i < uids.length; i += BATCH_OP_LIMIT) {
    const pointerRefs = uids
      .slice(i, i + BATCH_OP_LIMIT)
      .map((uid) =>
        db
          .collection(STUDENT_ASSIGNMENTS_ROOT)
          .doc(uid)
          .collection(STUDENT_ASSIGNMENT_ITEMS)
          .doc(assignmentId)
      );
    removed += await db.runTransaction(async (tx) => {
      const snaps = await Promise.all(pointerRefs.map((ref) => tx.get(ref)));
      let count = 0;
      for (const snap of snaps) {
        if (!snap.exists) continue;
        const pointerKind: unknown = snap.get('kind');
        if (snap.get('teacherUid') !== ownerUid) continue;
        if (kind && typeof pointerKind === 'string' && pointerKind !== kind)
          continue;
        tx.delete(snap.ref);
        count += 1;
      }
      return count;
    });
  }
  return removed;
}

const MINI_APP_STUDENT_DATA = [
  'receipts',
  'submissions',
  'published',
  'publishedOverride',
] as const;

export async function deleteMiniAppStudentData(
  db: admin.firestore.Firestore,
  sessionId: unknown,
  ownerUid: string
): Promise<boolean> {
  if (typeof sessionId !== 'string' || !sessionId || sessionId.includes('/'))
    return false;
  const sessionRef = db.collection('mini_app_sessions').doc(sessionId);
  const session = await sessionRef.get();
  if (!session.exists || session.get('teacherUid') !== ownerUid) return false;
  await Promise.all(
    MINI_APP_STUDENT_DATA.map((name) =>
      db.recursiveDelete(sessionRef.collection(name))
    )
  );
  return true;
}

async function handleAssignmentDeleted(
  assignmentId: string,
  ownerUid: string,
  kind: AssignmentKind,
  data: Record<string, unknown> | undefined
): Promise<void> {
  if (kind === 'mini-app' && ownerUid) {
    await deleteMiniAppStudentData(
      admin.firestore(),
      data?.sessionId,
      ownerUid
    ).catch((err: unknown) =>
      logger.warn('studentAssignmentCleanup: receipt cleanup failed', {
        assignmentId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
  const refs = pointerRefsFromAssignment(data);
  if (refs.length === 0) return;
  const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
  if (!hmacSecret) {
    logger.error('studentAssignmentCleanup: HMAC secret unavailable', {
      assignmentId,
    });
    return;
  }
  const removed = await deletePointersForAssignment(
    admin.firestore(),
    assignmentId,
    refs,
    hmacSecret,
    ownerUid,
    kind
  );
  logger.info('studentAssignmentCleanup: pointers removed', {
    assignmentId,
    removed,
  });
}

const triggerOptions = (document: string) => ({
  document,
  memory: '256MiB' as const,
  maxInstances: 5,
  secrets: [STUDENT_PSEUDONYM_HMAC_SECRET],
});

export const cleanupQuizAssignmentPointers = onDocumentDeleted(
  triggerOptions('users/{userId}/quiz_assignments/{assignmentId}'),
  (event) =>
    handleAssignmentDeleted(
      event.params.assignmentId,
      event.params.userId,
      'quiz',
      event.data?.data()
    )
);

export const cleanupVideoActivityAssignmentPointers = onDocumentDeleted(
  triggerOptions('users/{userId}/video_activity_assignments/{assignmentId}'),
  (event) =>
    handleAssignmentDeleted(
      event.params.assignmentId,
      event.params.userId,
      'video-activity',
      event.data?.data()
    )
);

export const cleanupGuidedLearningAssignmentPointers = onDocumentDeleted(
  triggerOptions('users/{userId}/guided_learning_assignments/{assignmentId}'),
  (event) =>
    handleAssignmentDeleted(
      event.params.assignmentId,
      event.params.userId,
      'guided-learning',
      event.data?.data()
    )
);

export const cleanupMiniAppAssignmentPointers = onDocumentDeleted(
  triggerOptions('users/{userId}/miniapp_assignments/{assignmentId}'),
  (event) =>
    handleAssignmentDeleted(
      event.params.assignmentId,
      event.params.userId,
      'mini-app',
      event.data?.data()
    )
);

export const cleanupFlashcardAssignmentPointers = onDocumentDeleted(
  triggerOptions('users/{userId}/flashcard_assignments/{assignmentId}'),
  (event) =>
    handleAssignmentDeleted(
      event.params.assignmentId,
      event.params.userId,
      'flashcards',
      event.data?.data()
    )
);

export const cleanupWritingAssignmentPointers = onDocumentDeleted(
  triggerOptions('users/{userId}/writing_assignment_records/{assignmentId}'),
  (event) =>
    handleAssignmentDeleted(
      event.params.assignmentId,
      event.params.userId,
      'writing',
      event.data?.data()
    )
);
