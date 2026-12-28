import { createContext, useContext, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import type { QuizResponseAnswer } from '@/types';

export type PreviousAnswer = Pick<
  QuizResponseAnswer,
  | 'questionId'
  | 'answer'
  | 'isCorrect'
  | 'earnedPoints'
  | 'possiblePoints'
  | 'rightPicks'
>;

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

export const PreviousAnswersLoaderContext =
  createContext<PreviousAnswersLoader>(callPreviousAnswers);

export function useMyPreviousAnswers(
  sessionId: string,
  responseKey: string | undefined,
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
