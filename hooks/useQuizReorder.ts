import { useCallback } from 'react';
import { doc, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { isTourSandboxActive } from '@/utils/tourSandbox';
import {
  REORDER_FAILED_MESSAGE,
  REORDER_FAILED_TOAST,
} from '@/utils/reorderFailedToast';
import type { DashboardContextValue } from '@/context/DashboardContextValue';

const QUIZZES_COLLECTION = 'quizzes';

export const useQuizReorder = (
  user: { uid: string } | null | undefined,
  addToast: DashboardContextValue['addToast']
) => {
  const uid = user?.uid;
  return useCallback(
    async (orderedIds: string[]) => {
      if (!uid || isTourSandboxActive()) return;
      const batch = writeBatch(db);
      orderedIds.forEach((id, index) => {
        batch.update(doc(db, 'users', uid, QUIZZES_COLLECTION, id), {
          order: index,
        });
      });
      try {
        await batch.commit();
      } catch (err) {
        console.error('[QuizWidget] Failed to persist reorder:', err);
        addToast(
          REORDER_FAILED_MESSAGE,
          'error',
          undefined,
          REORDER_FAILED_TOAST
        );
        throw err;
      }
    },
    [uid, addToast]
  );
};
