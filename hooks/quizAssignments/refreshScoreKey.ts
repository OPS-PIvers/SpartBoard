import { useCallback, useLayoutEffect, useRef } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizData, QuizSession } from '@/types';
import { logError } from '@/utils/logError';
import {
  assignmentFrozenFileId,
  hasEveryCurrentAnswerKey,
} from '@/utils/quizAssignBankDraw';
import {
  mergeScoreOnSubmitKey,
  SCORE_ON_SUBMIT_KEY_DOC,
} from '@/utils/quizScoreOnSubmit';
import { stableStringify } from '@/utils/stableStringify';
import { QUIZ_ASSIGNMENTS_COLLECTION } from './writers';

/** Lays today's answer keys over the server's instant-score key, as Publish does; true when it changed. */
export async function refreshScoreOnSubmitKey(
  userId: string,
  assignmentId: string,
  quizData: QuizData
): Promise<boolean> {
  // Same guard as Publish: only a frozen copy under fully loaded current keys may replace the server's key.
  if (!hasEveryCurrentAnswerKey(quizData)) return false;
  const assignmentRef = doc(
    db,
    'users',
    userId,
    QUIZ_ASSIGNMENTS_COLLECTION,
    assignmentId
  );
  const assignment = await getDoc(assignmentRef);
  if (typeof assignmentFrozenFileId(assignment.data()) !== 'string')
    return false;
  const keyRef = doc(assignmentRef, 'key', SCORE_ON_SUBMIT_KEY_DOC);
  const key = await getDoc(keyRef);
  if (!key.exists()) return false;
  const before: unknown = key.data()?.questions;
  const next = mergeScoreOnSubmitKey(before, quizData.questions);
  if (stableStringify(next) === stableStringify(before)) return false;
  await setDoc(keyRef, { questions: next });
  return true;
}

/** Wraps Reopen so the server's key takes today's answer settings first; parallel reopens share one refresh. */
export function useReopenWithCurrentKey(
  reopen: (responseKey: string) => Promise<void>,
  session: Pick<QuizSession, 'id' | 'assignmentId' | 'teacherUid'> | null,
  userId: string | undefined,
  /** The quiz this session grades against, under today's answer keys. */
  loadKeyQuiz: () => Promise<QuizData | null>
): (responseKey: string) => Promise<void> {
  const inFlight = useRef<{ id: string; run: Promise<unknown> } | null>(null);
  const loadRef = useRef(loadKeyQuiz);
  useLayoutEffect(() => {
    loadRef.current = loadKeyQuiz;
  });
  const sessionId = session?.id;
  const assignmentId = session?.assignmentId ?? sessionId;
  const owner = !!userId && session?.teacherUid === userId;
  return useCallback(
    async (responseKey: string) => {
      if (owner && userId && assignmentId) {
        if (inFlight.current?.id !== assignmentId) {
          const run = loadRef
            .current()
            .then((quiz) =>
              quiz ? refreshScoreOnSubmitKey(userId, assignmentId, quiz) : false
            )
            .catch((err: unknown) =>
              logError('refreshScoreOnSubmitKey', err, { assignmentId })
            )
            .finally(() => {
              if (inFlight.current?.run === run) inFlight.current = null;
            });
          inFlight.current = { id: assignmentId, run };
        }
        await inFlight.current?.run;
      }
      await reopen(responseKey);
    },
    [owner, userId, assignmentId, reopen]
  );
}
