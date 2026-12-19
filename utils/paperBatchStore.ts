import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  PaperBatch,
  PaperCopyGroupPlan,
  PaperPendingReview,
} from '@/types';

const PAPER_BATCHES_COLLECTION = 'paper_batches';

const PENDING_COPY_SCAN_LIMIT = 25;

const batchesRef = (userId: string) =>
  collection(db, 'users', userId, PAPER_BATCHES_COLLECTION);

export async function savePaperBatch(
  userId: string,
  batch: PaperBatch
): Promise<void> {
  await setDoc(doc(batchesRef(userId), batch.id), batch);
}

export async function savePrintedCopyBatch(
  userId: string,
  assignmentId: string,
  batch: PaperBatch
): Promise<void> {
  const commit = writeBatch(db);
  commit.set(doc(batchesRef(userId), batch.id), batch);
  commit.update(doc(db, 'users', userId, 'quiz_assignments', assignmentId), {
    paperCopyBatchIds: arrayUnion(batch.id),
    updatedAt: Date.now(),
  });
  await commit.commit();
}

export async function savePrintedCopyPlan(
  userId: string,
  assignmentId: string,
  groups: PaperCopyGroupPlan[]
): Promise<void> {
  await updateDoc(doc(db, 'users', userId, 'quiz_assignments', assignmentId), {
    paperCopyGroups: groups,
    updatedAt: Date.now(),
  });
}

export async function getPaperBatch(
  userId: string,
  batchId: string
): Promise<PaperBatch | null> {
  const snap = await getDoc(doc(batchesRef(userId), batchId));
  return snap.exists() ? (snap.data() as PaperBatch) : null;
}

export function subscribePaperBatchIndex(
  userId: string,
  onChange: (index: { id: string; quizId: string }[]) => void,
  onError: (err: unknown) => void
): () => void {
  return onSnapshot(
    batchesRef(userId),
    (snap) =>
      onChange(
        snap.docs.map((d) => ({
          id: d.id,
          quizId: (d.data() as PaperBatch).quizId,
        }))
      ),
    onError
  );
}

export async function listPaperBatchesForQuiz(
  userId: string,
  quizId: string
): Promise<PaperBatch[]> {
  const snap = await getDocs(
    query(batchesRef(userId), where('quizId', '==', quizId))
  );
  return snap.docs
    .map((d) => d.data() as PaperBatch)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function listPendingQuizCopyBatches(
  userId: string,
  max = PENDING_COPY_SCAN_LIMIT
): Promise<PaperBatch[]> {
  const snap = await getDocs(
    query(
      batchesRef(userId),
      orderBy('pendingQuizCopy.requestedAt'),
      limit(max)
    )
  );
  return snap.docs.map((d) => d.data() as PaperBatch);
}

export async function clearPendingQuizCopy(
  userId: string,
  batchId: string,
  quizId: string
): Promise<void> {
  await updateDoc(doc(batchesRef(userId), batchId), {
    quizId,
    pendingQuizCopy: deleteField(),
  });
}

export async function savePendingReview(
  userId: string,
  batchId: string,
  review: PaperPendingReview | null
): Promise<void> {
  await updateDoc(doc(batchesRef(userId), batchId), {
    pendingReview: review ?? deleteField(),
  });
}

export async function deletePaperBatch(
  userId: string,
  batchId: string
): Promise<void> {
  await deleteDoc(doc(batchesRef(userId), batchId));
}

export async function deletePaperBatchesForQuiz(
  userId: string,
  quizId: string
): Promise<void> {
  const snap = await getDocs(
    query(batchesRef(userId), where('quizId', '==', quizId))
  );
  if (snap.empty) return;
  const writes = writeBatch(db);
  for (const d of snap.docs) writes.delete(d.ref);
  await writes.commit();
}
