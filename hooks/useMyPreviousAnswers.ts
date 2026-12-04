import { createContext, useContext, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { logError } from '@/utils/logError';

/** One answer from the student's last finished attempt, as `getMyPreviousAnswersV1` returns it. */
export interface PreviousAnswer {
  questionId: string;
  answer: string;
  /** Present only when the teacher turned marks on and the answer is graded. */
  isCorrect?: boolean;
  earnedPoints?: number;
  possiblePoints?: number;
  /** Choose-all picks that were right; absent when the student picked more than the key holds. */
  rightPicks?: string[];
}

export interface PreviousAnswersResult {
  attempt?: number;
  answers: PreviousAnswer[];
}

export type PreviousAnswersLoader = (req: {
  sessionId: string;
  responseKey: string;
}) => Promise<PreviousAnswersResult>;

const callPreviousAnswers: PreviousAnswersLoader = async (req) =>
  (
    await httpsCallable<typeof req, PreviousAnswersResult>(
      functions,
      'getMyPreviousAnswersV1'
    )(req)
  ).data;

/** Lets a dev harness or test supply a student's previous answers. */
export const PreviousAnswersLoaderContext =
  createContext<PreviousAnswersLoader>(callPreviousAnswers);

/** The last attempt's answers by question id during a later attempt; null until loaded or when off. */
export function useMyPreviousAnswers(
  sessionId: string,
  responseKey: string | undefined,
  /** Null while previous answers can't show (setting off, first attempt). Changes with each attempt. */
  refreshKey: string | null
): ReadonlyMap<string, PreviousAnswer> | null {
  const load = useContext(PreviousAnswersLoaderContext);
  const key =
    responseKey && refreshKey
      ? `${sessionId}/${responseKey}/${refreshKey}`
      : null;
  const [state, setState] = useState<{
    key: string;
    byId: ReadonlyMap<string, PreviousAnswer>;
  } | null>(null);

  useEffect(() => {
    if (!key || !responseKey) return;
    let live = true;
    load({ sessionId, responseKey })
      .then((res) => {
        if (!live) return;
        const answers = Array.isArray(res?.answers) ? res.answers : [];
        setState({
          key,
          byId: new Map(answers.map((a) => [a.questionId, a])),
        });
      })
      .catch((err: unknown) => {
        logError('useMyPreviousAnswers', err, { sessionId, responseKey });
      });
    return () => {
      live = false;
    };
  }, [key, load, sessionId, responseKey]);

  return key && state?.key === key ? state.byId : null;
}
