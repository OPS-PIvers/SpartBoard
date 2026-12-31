import { doc, onSnapshot, type DocumentData } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { FlashcardProgress } from '@/types';
import { isPermissionDenied } from '@/utils/firestoreErrors';
import { FC_RECEIPTS_COLLECTION } from '@/utils/flashcardSessionContent';

interface OwnProgressListenerArgs {
  sessionId: string;
  studentUid: string;
  onValue: (value: FlashcardProgress | null, first: boolean) => void;
  onError: (error: unknown) => void;
}

export interface OwnProgressListener {
  recheckResults: () => void;
  stop: () => void;
}

export function listenToOwnProgress({
  sessionId,
  studentUid,
  onValue,
  onError,
}: OwnProgressListenerArgs): OwnProgressListener {
  let first = true;
  let onReceipt = false;
  let retriedMissingReceipt = false;
  let unsubscribe: () => void = () => undefined;

  const emit = (data: DocumentData | null) => {
    onValue(data as FlashcardProgress | null, first);
    first = false;
    retriedMissingReceipt = false;
  };
  const refIn = (subcollection: string) =>
    doc(db, 'flashcard_sessions', sessionId, subcollection, studentUid);

  function listenToReceipt(denied: unknown) {
    onReceipt = true;
    let seen: string | null = null;
    unsubscribe = onSnapshot(
      refIn(FC_RECEIPTS_COLLECTION),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!snapshot.exists() && snapshot.metadata.fromCache) return;
        const data = snapshot.data();
        const content = JSON.stringify(data ?? null);
        if (content === seen) return;
        const changed = seen !== null;
        seen = content;
        if (changed) {
          listenToProgress();
        } else if (typeof data?.submittedAt === 'number') {
          emit(data);
        } else if (retriedMissingReceipt) {
          onError(denied);
        } else {
          retriedMissingReceipt = true;
          listenToProgress();
        }
      },
      onError
    );
  }

  function listenToProgress() {
    unsubscribe();
    onReceipt = false;
    unsubscribe = onSnapshot(
      refIn('progress'),
      (snapshot) =>
        emit(
          snapshot.exists()
            ? snapshot.data({ serverTimestamps: 'estimate' })
            : null
        ),
      (error) => {
        if (isPermissionDenied(error)) listenToReceipt(error);
        else onError(error);
      }
    );
  }

  listenToProgress();
  return {
    recheckResults: () => {
      if (onReceipt) listenToProgress();
    },
    stop: () => unsubscribe(),
  };
}
