import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  isAnswerSubmitted,
  isFreeResponseType,
  type QuizPublicQuestion,
  type QuizResponse,
} from '@/types';
import { auth } from '@/config/firebase';
import { countWords } from '@/utils/wordCount';
import { wordLimitStatus } from '@/utils/wordLimit';
import { logError } from '@/utils/logError';
import { isViewAsTab, studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import {
  dropOtherStudentsQuizDrafts,
  keepQuizDrafts,
  quizDraftKey,
  restoreQuizDrafts,
  type QuizDraft,
} from './quizDraftStore';

type AnswerWriter = (
  qId: string,
  answer: string,
  speedBonus?: number,
  opts?: { isDraft?: boolean; liveRevisit?: boolean }
) => Promise<void>;

const savedOf =
  (answers: QuizResponse['answers'] | undefined) => (qid: string) =>
    answers?.find((a) => a.questionId === qid);

/** The student's kept unsaved answers for this screen, read once when it mounts (null key: Live view, View as, previews). */
export function useKeptQuizDrafts(
  watching: boolean,
  sessionId: string,
  response: QuizResponse | null | undefined,
  attempt: number
) {
  const [draftKey] = useState(() =>
    !watching &&
    !studentPreviewBlocksWrite() &&
    !isViewAsTab &&
    response?._responseKey
      ? quizDraftKey(
          sessionId,
          response._responseKey,
          response.joinedAt ?? 0,
          attempt,
          auth.currentUser?.uid ?? response.studentUid
        )
      : null
  );
  const [restored] = useState<Record<string, QuizDraft>>(() => {
    // A student reaching the quiz screen drops what another student left here.
    if (draftKey !== null) dropOtherStudentsQuizDrafts(auth.currentUser);
    return restoreQuizDrafts(draftKey, savedOf(response?.answers));
  });
  const editedAtRef = useRef<Record<string, number>>(
    Object.fromEntries(
      Object.entries(restored).map(([qid, d]) => [qid, d.editedAt])
    )
  );
  const initialAnswers = (): Record<string, string> =>
    Object.fromEntries(
      Object.entries(restored).map(([qid, d]) => [qid, d.value])
    );
  return { draftKey, restored, editedAtRef, initialAnswers };
}

/** Keeps every edited answer until the server confirms it, so a pause, closed class or reload can't drop it. */
export function useKeepQuizDrafts(
  draftKey: string | null,
  answers: Record<string, string>,
  editedAtRef: { current: Record<string, number> },
  saved: QuizResponse['answers'] | undefined
): void {
  useLayoutEffect(() => {
    keepQuizDrafts(draftKey, answers, editedAtRef.current, savedOf(saved));
  }, [draftKey, answers, editedAtRef, saved]);
}

/** Restored answers on other questions save once when the screen comes back, under the same gates as autosave. */
export function useResendKeptDrafts(args: {
  restored: Record<string, QuizDraft>;
  currentQid: string | undefined;
  saved: QuizResponse['answers'] | undefined;
  questions: readonly QuizPublicQuestion[];
  studentPaced: boolean;
  reopened: boolean;
  write: { current: AnswerWriter };
}): void {
  const resend = useEffectEvent(() => {
    const { restored, currentQid, saved, questions, write } = args;
    for (const [qid, { value }] of Object.entries(restored)) {
      if (qid === currentQid || value === '') continue;
      const prior = saved?.find((a) => a.questionId === qid);
      if (prior?.timedOut === true || prior?.unresponded) continue;
      const q = questions.find((x) => x.id === qid);
      if (!q || q.timeLimit > 0) continue;
      const revisit = !!prior && isAnswerSubmitted(prior);
      const revisitSaves =
        args.studentPaced &&
        (args.reopened || isFreeResponseType(q.type)) &&
        !wordLimitStatus(countWords(value), q).blocked;
      if (revisit && !revisitSaves) continue;
      void write
        .current(
          qid,
          value,
          undefined,
          revisit ? { isDraft: true, liveRevisit: true } : { isDraft: true }
        )
        .catch((err: unknown) => {
          logError('QuizStudentApp.keptDraftResend', err, { questionId: qid });
        });
    }
  });
  useEffect(() => {
    resend();
  }, []);
}
