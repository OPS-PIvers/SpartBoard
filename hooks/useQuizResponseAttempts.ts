import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  QuizCountedChoices,
  QuizResponse,
  QuizSessionSection,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import { logError } from '@/utils/logError';
import { notChosenQuestionIds } from '@/utils/quizSections';

/** A server-saved copy of one finished attempt (docs/plans/shipped/QUIZ_ATTEMPT_HISTORY.md D1). */
export type QuizAttemptCopy = Partial<QuizResponse> & {
  n: number;
  closed?: boolean;
};

/** An earlier attempt read as a finished response; its own grades replace the live ones. */
export function attemptAsResponse(
  live: QuizResponse,
  copy: QuizAttemptCopy,
  sections?: readonly QuizSessionSection[]
): QuizResponse {
  const asCompleted = {
    answers: copy.answers ?? [],
    servedQuestionIds: copy.servedQuestionIds,
    status: 'completed',
  };
  // The copy keeps the pick its score was computed with.
  const notChosen = notChosenQuestionIds(
    {
      ...asCompleted,
      countedChoices: copy.countedChoices,
      completedAttempts: copy.n,
    },
    sections
  );
  return {
    ...live,
    ...asCompleted,
    status: 'completed',
    // Its random numbers belong to this attempt, not the live one.
    completedAttempts: copy.n,
    grading: copy.grading,
    score: copy.score ?? null,
    submittedAt: copy.submittedAt ?? null,
    [NOT_CHOSEN]: notChosen.length > 0 ? notChosen : undefined,
    // The picker edits the live attempt only.
    countedChoices: undefined,
    tabSwitchWarnings: copy.tabSwitchWarnings,
    tabExits: copy.tabExits,
    autoSubmitted: copy.autoSubmitted,
    timeUp: copy.timeUp,
    attemptStartedAt: copy.attemptStartedAt,
    // Recordings archived after the copy was saved land on the live doc only.
    artifactArchive:
      copy.artifactArchive || live.artifactArchive
        ? { ...copy.artifactArchive, ...live.artifactArchive }
        : undefined,
  };
}

/** True when a response has a finished attempt before its current one (a retake in progress counts). */
export function hasEarlierAttempts(r: QuizResponse): boolean {
  const done = r.completedAttempts ?? (r.status === 'completed' ? 1 : 0);
  return r.status === 'completed' ? done >= 2 : done >= 1;
}

/** Every finished attempt of each response, oldest first, the latest being the live doc; for exports and print. */
export async function loadEveryAttempt(
  sessionId: string,
  responses: readonly QuizResponse[],
  keyOf: (response: QuizResponse) => string,
  /** A dev harness's copies, used instead of Firestore. */
  source?: QuizAttemptSource | null,
  sections?: readonly QuizSessionSection[]
): Promise<Map<string, QuizResponse[]>> {
  const out = new Map<string, QuizResponse[]>();
  await Promise.all(
    responses.map(async (live) => {
      const key = keyOf(live);
      const done =
        live.completedAttempts ?? (live.status === 'completed' ? 1 : 0);
      const latest = {
        ...live,
        completedAttempts:
          live.status === 'completed' ? Math.max(done, 1) : done + 1,
      };
      if (!hasEarlierAttempts(live)) {
        out.set(key, [latest]);
        return;
      }
      const copies = source
        ? (source(sessionId, key) ?? [])
        : (
            await getDocs(
              collection(
                db,
                'quiz_sessions',
                sessionId,
                'responses',
                key,
                'attempts'
              )
            )
          ).docs.map((d) => d.data() as QuizAttemptCopy);
      const earlier = copies
        .filter((c) => c.closed === true && typeof c.n === 'number')
        .sort((a, b) => a.n - b.n)
        .map((c) => ({
          ...attemptAsResponse(live, c, sections),
          completedAttempts: c.n,
        }));
      out.set(key, [...earlier, latest]);
    })
  );
  return out;
}

/** A finished attempt that answered nothing; an empty retake can leave its count unchanged, so its copies are checked too. */
function finishedBlank(r: QuizResponse): boolean {
  return (
    r.status === 'completed' &&
    !(r.answers ?? []).some(
      (a) =>
        !a.unresponded &&
        ((a.artifacts?.length ?? 0) > 0 || (a.answer ?? '').trim() !== '')
    )
  );
}

const mayHaveEarlier = (r: QuizResponse) =>
  hasEarlierAttempts(r) || finishedBlank(r);

/** Every attempt of each student who has an earlier one, oldest first, the last being the live response; follows grade writes. */
export function useEveryQuizAttempt(
  sessionId: string | null | undefined,
  responses: readonly QuizResponse[],
  keyOf: (response: QuizResponse) => string,
  enabled: boolean,
  sections?: readonly QuizSessionSection[]
): ReadonlyMap<string, QuizResponse[]> {
  const override = useContext(QuizAttemptSourceContext);
  const keys =
    enabled && sessionId
      ? responses.filter(mayHaveEarlier).map(keyOf).sort().join('|')
      : '';
  const [copies, setCopies] = useState<{
    scope: string;
    byKey: ReadonlyMap<string, QuizAttemptCopy[]>;
  } | null>(null);
  const scope = `${sessionId ?? ''}::${keys}`;

  useEffect(() => {
    if (override || !sessionId || !keys) return;
    const byKey = new Map<string, QuizAttemptCopy[]>();
    const unsubs = keys.split('|').map((key) =>
      onSnapshot(
        collection(
          db,
          'quiz_sessions',
          sessionId,
          'responses',
          key,
          'attempts'
        ),
        (snap) => {
          byKey.set(
            key,
            snap.docs
              .map((d) => d.data() as QuizAttemptCopy)
              .filter((c) => typeof c.n === 'number')
          );
          setCopies({ scope: `${sessionId}::${keys}`, byKey: new Map(byKey) });
        },
        (err) =>
          logError('useEveryQuizAttempt', err, { sessionId, responseKey: key })
      )
    );
    return () => unsubs.forEach((u) => u());
  }, [override, sessionId, keys]);

  return useMemo(() => {
    const out = new Map<string, QuizResponse[]>();
    if (!enabled || !sessionId) return out;
    for (const live of responses.filter(mayHaveEarlier)) {
      const key = keyOf(live);
      const saved = override
        ? (override(sessionId, key) ?? [])
        : copies?.scope === scope
          ? (copies.byKey.get(key) ?? [])
          : [];
      const earlier = saved
        .filter((c) => c.closed === true)
        .sort((a, b) => a.n - b.n)
        .map((c) => attemptAsResponse(live, c, sections));
      if (earlier.length > 0) out.set(key, [...earlier, live]);
    }
    return out;
  }, [responses, enabled, sessionId, override, copies, scope, keyOf, sections]);
}

export type QuizAttemptSource = (
  sessionId: string,
  responseKey: string
) => QuizAttemptCopy[] | null;

/** Lets a dev harness supply attempt copies without Firestore. */
export const QuizAttemptSourceContext = createContext<QuizAttemptSource | null>(
  null
);

/** Saved attempt copies for one response, oldest first; null while loading or when off. */
export function useQuizResponseAttempts(
  sessionId: string | null | undefined,
  responseKey: string | null | undefined,
  enabled: boolean
): QuizAttemptCopy[] | null {
  const override = useContext(QuizAttemptSourceContext);
  const key =
    enabled && !override && sessionId && responseKey
      ? `${sessionId}/${responseKey}`
      : null;
  const [state, setState] = useState<{
    key: string;
    copies: QuizAttemptCopy[];
  } | null>(null);

  useEffect(() => {
    if (!key || !sessionId || !responseKey) return;
    return onSnapshot(
      collection(
        db,
        'quiz_sessions',
        sessionId,
        'responses',
        responseKey,
        'attempts'
      ),
      (snap) =>
        setState({
          key,
          copies: snap.docs
            .map((d) => d.data() as QuizAttemptCopy)
            .filter((c) => typeof c.n === 'number')
            .sort((a, b) => a.n - b.n),
        }),
      (err) =>
        logError('useQuizResponseAttempts', err, { sessionId, responseKey })
    );
  }, [key, sessionId, responseKey]);

  if (!enabled || !sessionId || !responseKey) return null;
  if (override) return override(sessionId, responseKey);
  return state?.key === key ? state.copies : null;
}

/** One earlier attempt as `getMyQuizAttemptsV1` returns it to its student. */
export interface MyQuizAttempt {
  n: number;
  submittedAt: number | null;
  score: number | null;
  /** Point total behind `score`; absent from older servers and ungraded attempts. */
  points?: { earned: number; possible: number };
  answers?: { questionId: string; answer: string; isCorrect?: boolean }[];
  grading?: QuizResponse['grading'];
  servedQuestionIds?: string[];
  /** The teacher's choose-N pick for this attempt. */
  countedChoices?: QuizCountedChoices;
  /** Random-number answers from this attempt's own numbers, when answers are shown. */
  calcAnswers?: Record<string, string>;
}

/** The score that counts when the teacher picked Highest or Average; absent for Latest. */
export interface MyQuizFinalScore {
  policy: 'highest' | 'average';
  score: number;
}

export interface MyQuizAttemptsResult {
  attempts: MyQuizAttempt[];
  finalScore?: MyQuizFinalScore;
}

export type MyQuizAttemptsLoader = (req: {
  sessionId: string;
  responseKey: string;
}) => Promise<MyQuizAttemptsResult>;

const callMyQuizAttempts: MyQuizAttemptsLoader = async (req) =>
  (
    await httpsCallable<typeof req, MyQuizAttemptsResult>(
      functions,
      'getMyQuizAttemptsV1'
    )(req)
  ).data;

/** Lets a dev harness or test supply a student's earlier attempts. */
export const MyQuizAttemptsLoaderContext =
  createContext<MyQuizAttemptsLoader>(callMyQuizAttempts);

/** A student's own earlier attempts and Final score as their results settings allow; none when off. */
export function useMyQuizAttempts(
  sessionId: string,
  responseKey: string | undefined,
  /** Changes whenever the server's answer could (new attempt, results setting). */
  refreshKey: string | null
): MyQuizAttemptsResult {
  const load = useContext(MyQuizAttemptsLoaderContext);
  const key =
    responseKey && refreshKey
      ? `${sessionId}/${responseKey}/${refreshKey}`
      : null;
  const [state, setState] = useState<{
    key: string;
    result: MyQuizAttemptsResult;
  } | null>(null);

  useEffect(() => {
    if (!key || !responseKey) return;
    let live = true;
    load({ sessionId, responseKey })
      .then((res) => {
        if (live)
          setState({
            key,
            result: {
              attempts: Array.isArray(res?.attempts) ? res.attempts : [],
              ...(res?.finalScore ? { finalScore: res.finalScore } : {}),
            },
          });
      })
      .catch((err: unknown) => {
        logError('useMyQuizAttempts', err, { sessionId, responseKey });
      });
    return () => {
      live = false;
    };
  }, [key, load, sessionId, responseKey]);

  return state && state.key === key ? state.result : NO_ATTEMPTS;
}

const NO_ATTEMPTS: MyQuizAttemptsResult = { attempts: [] };

/** The student's live response with an earlier attempt's answers and grades in place. */
export function myAttemptAsResponse<R extends QuizResponse>(
  live: R,
  attempt: MyQuizAttempt
): R {
  return {
    ...live,
    status: 'completed',
    answers: (attempt.answers ?? []).map((a) => ({ ...a, answeredAt: 0 })),
    grading: attempt.grading,
    score: attempt.score,
    submittedAt: attempt.submittedAt,
    servedQuestionIds: attempt.servedQuestionIds,
    // The live pick and attempt count belong to the current attempt.
    countedChoices: attempt.countedChoices,
    completedAttempts: attempt.n,
    artifactArchive: undefined,
  };
}
