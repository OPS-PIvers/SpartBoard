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
  let unsubscribe: () => void = () => undefined;

  const emit = (data: DocumentData | null) => {
    onValue(data as FlashcardProgress | null, first);
    first = false;
  };
  const refIn = (subcollection: string) =>
    doc(db, 'flashcard_sessions', sessionId, subcollection, studentUid);

  function listenToReceipt(denied: unknown) {
    onReceipt = true;
    let opened = false;
    unsubscribe = onSnapshot(
      refIn(FC_RECEIPTS_COLLECTION),
      (snapshot) => {
        if (opened) {
          listenToProgress();
          return;
        }
        opened = true;
        const data = snapshot.data();
        if (typeof data?.submittedAt === 'number') emit(data);
        else onError(denied);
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
