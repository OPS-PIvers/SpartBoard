import { arrayUnion, deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions, isAuthBypass } from '@/config/firebase';
import type {
  PollConfig,
  PollQuestion,
  PollSessionDoc,
  PollSessionQuestion,
} from '@/types';
import { generatePollCode, normalizePollCode } from '@/utils/pollCode';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import {
  clampQuestionIndex,
  getPollQuestions,
  isTextQuestion,
} from '@/utils/pollQuestions';

const POLL_SESSIONS = 'poll_sessions';

export const makePollSessionId = (
  teacherUid: string,
  pollSessionId: string
): string => `${teacherUid}_${pollSessionId}`;

export interface PollVoteEntry {
  id: string;
  questionIndex?: number;
  optionIndex?: number;
  text?: string;
  votedAt?: number;
  answeredAt?: number;
}

export const answerTime = (a: PollVoteEntry, now = Date.now()): number =>
  a.answeredAt ?? Math.min(a.votedAt ?? 0, now);

export const aggregateVotes = (
  votes: PollVoteEntry[],
  questionIndex: number,
  optionCount: number
): number[] => {
  const explicit = new Map<string, number | undefined>();
  const legacy = new Map<string, number | undefined>();

  for (const vote of votes) {
    const hasIndex = Number.isInteger(vote.questionIndex);
    if ((hasIndex ? vote.questionIndex : 0) !== questionIndex) continue;
    if (!vote.id) continue;
    const separator = vote.id.indexOf('_');
    const voterUid =
      hasIndex && separator !== -1 ? vote.id.slice(separator + 1) : vote.id;
    (hasIndex ? explicit : legacy).set(voterUid, vote.optionIndex);
  }

  for (const [voterUid, optionIndex] of legacy) {
    if (!explicit.has(voterUid)) explicit.set(voterUid, optionIndex);
  }

  const tally = new Array<number>(optionCount).fill(0);
  for (const optionIndex of explicit.values()) {
    if (
      optionIndex !== undefined &&
      Number.isInteger(optionIndex) &&
      optionIndex >= 0 &&
      optionIndex < optionCount
    ) {
      tally[optionIndex] += 1;
    }
  }
  return tally;
};

export const toSessionQuestions = (
  questions: PollQuestion[]
): PollSessionQuestion[] =>
  questions.map((q) => ({
    id: q.id,
    question: q.question,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
    ...(q.kind === 'scale'
      ? {
          kind: 'scale' as const,
          scaleLow: q.scaleLow ?? '',
          scaleHigh: q.scaleHigh ?? '',
        }
      : {}),
    ...(q.kind === 'words' || q.kind === 'text' ? { kind: q.kind } : {}),
  }));

export const toSessionResultsState = (
  config: PollConfig
): Pick<
  PollSessionDoc,
  'hideResults' | 'revealedQuestions' | 'lockedQuestions' | 'shownAnswers'
> => {
  const questions = getPollQuestions(config);
  const indexesOf = (ids: string[] | undefined): number[] => {
    const wanted = new Set(ids ?? []);
    return questions.flatMap((q, i) => (wanted.has(q.id) ? [i] : []));
  };
  return {
    hideResults: config.hideResults === true,
    revealedQuestions: indexesOf(config.revealedQuestionIds),
    lockedQuestions: indexesOf(config.lockedQuestionIds),
    shownAnswers: indexesOf(config.answerShownQuestionIds).flatMap((i) =>
      questions[i].options.flatMap((o) =>
        o.correct ? [`${questions[i].id}:${o.id}`] : []
      )
    ),
  };
};

const CALL_TIMEOUT = { timeout: 8000 };

const mintUniquePollCode = async (
  boardShareId?: string | null
): Promise<string> => {
  if (isAuthBypass) return generatePollCode();
  const { data } = await httpsCallable<{ shareId?: string }, { code: string }>(
    functions,
    'mintPollCodeV1',
    CALL_TIMEOUT
  )(boardShareId ? { shareId: boardShareId } : {});
  return data.code;
};

const claimSharedPollCode = async (
  code: string,
  boardShareId: string
): Promise<boolean> => {
  if (isAuthBypass) return true;
  try {
    const { data } = await httpsCallable<
      { code: string; shareId: string },
      { claimed: boolean }
    >(
      functions,
      'claimPollCodeV1',
      CALL_TIMEOUT
    )({ code, shareId: boardShareId });
    return data.claimed !== false;
  } catch (err: unknown) {
    console.warn('[pollSession] code claim failed', err);
    return true;
  }
};

const writeSessionDoc = async (
  teacherUid: string,
  code: string,
  config: PollConfig,
  state: { active: boolean; startedAt: number | null }
): Promise<number> => {
  const questions = getPollQuestions(config);
  const currentQuestionIndex = clampQuestionIndex(
    config.currentQuestionIndex,
    questions.length
  );
  const payload: PollSessionDoc = {
    id: code,
    teacherUid,
    code,
    questions: toSessionQuestions(questions),
    optionCounts: questions.map((q) => q.options.length),
    textQuestions: questions.flatMap((q, i) => (isTextQuestion(q) ? [i] : [])),
    currentQuestionIndex,
    active: state.active,
    startedAt: state.startedAt,
    updatedAt: Date.now(),
    ...toSessionResultsState(config),
    ...(await sessionDistrictStamp()),
  };
  await setDoc(
    doc(db, POLL_SESSIONS, makePollSessionId(teacherUid, code)),
    payload,
    {
      merge: true,
    }
  );
  return currentQuestionIndex;
};

export const ensurePollJoinCode = async (
  config: PollConfig,
  teacherUid: string,
  boardShareId?: string | null
): Promise<string | null> => {
  if (config.joinCode) return null;
  const code = await mintUniquePollCode(boardShareId);
  await writeSessionDoc(teacherUid, code, config, {
    active: false,
    startedAt: null,
  });
  return code;
};

const POINTER_RETRY_MS = [1500, 3000];

export interface PollJoin {
  sessionId: string;
  voterId: string;
}

const resolveCode = async (
  code: string
): Promise<PollJoin | null | undefined> => {
  try {
    const { data } = await httpsCallable<
      { code: string },
      { sessionId: string | null; voterId?: string | null }
    >(
      functions,
      'resolvePollCodeV1',
      CALL_TIMEOUT
    )({ code });
    return data.sessionId
      ? { sessionId: data.sessionId, voterId: data.voterId ?? '' }
      : null;
  } catch (err: unknown) {
    console.warn('[pollSession] code lookup failed', err);
    return undefined;
  }
};

export const lookupPollSessionByCode = async (
  rawCode: string
): Promise<(PollJoin & { data: PollSessionDoc }) | null> => {
  const code = normalizePollCode(rawCode);
  if (!code || isAuthBypass) return null;
  let join = await resolveCode(code);
  for (const wait of POINTER_RETRY_MS) {
    if (join) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    join = await resolveCode(code);
  }
  if (!join) return null;
  const snap = await getDoc(doc(db, POLL_SESSIONS, join.sessionId));
  if (!snap.exists()) return null;
  return { ...join, data: snap.data() as PollSessionDoc };
};

export const retirePollSession = async (
  teacherUid: string,
  code: string
): Promise<void> => {
  try {
    await setDoc(
      doc(db, POLL_SESSIONS, makePollSessionId(teacherUid, code)),
      {
        questions: [],
        optionCounts: [],
        textQuestions: [],
        active: false,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch {
    // Best effort: the new session must still start.
  }
};

export const isForeignPollCode = (
  config: PollConfig,
  teacherUid: string | undefined,
  boardShareId?: string | null
): boolean =>
  !boardShareId &&
  !!config.joinCodeOwnerUid &&
  config.joinCodeOwnerUid !== teacherUid &&
  config.lastPollSessionOwnerUid !== teacherUid &&
  config.activePollSessionOwnerUid !== teacherUid;

export const startPollSession = async (
  config: PollConfig,
  teacherUid: string,
  mode: 'fresh' | 'resume',
  boardShareId?: string | null
): Promise<PollConfig> => {
  const rotate = mode === 'fresh' && !!config.lastPollSessionId;
  const refused =
    !rotate &&
    !!boardShareId &&
    !!config.joinCode &&
    config.lastPollSessionOwnerUid !== teacherUid &&
    !(await claimSharedPollCode(config.joinCode, boardShareId));
  const foreignCode =
    refused || isForeignPollCode(config, teacherUid, boardShareId);
  const freshState = mode === 'fresh' || foreignCode;
  const reuse = !rotate && !foreignCode && !!config.joinCode;
  const code =
    reuse && config.joinCode
      ? config.joinCode
      : await mintUniquePollCode(boardShareId);
  const base: PollConfig = freshState
    ? {
        ...config,
        revealedQuestionIds: [],
        lockedQuestionIds: [],
        answerShownQuestionIds: [],
        hiddenResponses: [],
      }
    : config;
  const currentQuestionIndex = await writeSessionDoc(teacherUid, code, base, {
    active: true,
    startedAt: Date.now(),
  });
  const previousCode = config.joinCode;
  const previousOwner = config.lastPollSessionOwnerUid ?? teacherUid;
  if (
    rotate &&
    previousCode &&
    previousCode !== code &&
    previousOwner === teacherUid
  ) {
    await retirePollSession(teacherUid, previousCode);
  }
  return {
    ...base,
    joinCode: code,
    ...(!reuse ||
    (!boardShareId &&
      !config.joinCodeOwnerUid &&
      config.lastPollSessionOwnerUid === teacherUid)
      ? { joinCodeOwnerUid: teacherUid }
      : {}),
    activePollSessionId: code,
    activePollSessionOwnerUid: teacherUid,
    currentQuestionIndex,
    lastPollSessionId: freshState ? null : (config.lastPollSessionId ?? null),
    ...(foreignCode ? { lastPollSessionOwnerUid: null } : {}),
  };
};

export const stopPollSession = async (
  config: PollConfig,
  teacherUid: string
): Promise<PollConfig> => {
  const active = config.activePollSessionId ?? null;
  if (active) {
    await setDoc(
      doc(db, POLL_SESSIONS, makePollSessionId(teacherUid, active)),
      { active: false, updatedAt: Date.now() },
      { merge: true }
    );
  }
  return {
    ...config,
    activePollSessionId: null,
    activePollSessionOwnerUid: null,
    lastPollSessionId: active ?? config.lastPollSessionId ?? null,
    lastPollSessionOwnerUid: active
      ? (config.activePollSessionOwnerUid ?? null)
      : (config.lastPollSessionOwnerUid ?? null),
  };
};

export const withStoppedSessionEnded = (config: PollConfig): PollConfig =>
  config.activePollSessionId || !config.lastPollSessionId
    ? config
    : {
        ...config,
        joinCode: null,
        joinCodeOwnerUid: null,
        lastPollSessionId: null,
        lastPollSessionOwnerUid: null,
      };

export const setSessionQuestionIndex = async (
  teacherUid: string,
  sessionId: string,
  questionIndex: number
): Promise<void> => {
  await setDoc(
    doc(db, POLL_SESSIONS, makePollSessionId(teacherUid, sessionId)),
    { currentQuestionIndex: questionIndex, updatedAt: Date.now() },
    { merge: true }
  );
};

export const syncSessionResultsState = async (
  teacherUid: string,
  sessionId: string,
  config: PollConfig
): Promise<void> => {
  await setDoc(
    doc(db, POLL_SESSIONS, makePollSessionId(teacherUid, sessionId)),
    { ...toSessionResultsState(config), updatedAt: Date.now() },
    { merge: true }
  );
};

const hiddenWordsDoc = (
  teacherUid: string,
  sessionId: string,
  questionId: string
) =>
  doc(
    db,
    POLL_SESSIONS,
    makePollSessionId(teacherUid, sessionId),
    'hidden_words',
    questionId
  );

export const hidePollWord = async (
  teacherUid: string,
  sessionId: string,
  questionId: string,
  word: string
): Promise<void> => {
  await setDoc(
    hiddenWordsDoc(teacherUid, sessionId, questionId),
    { words: arrayUnion(word), ...(await sessionDistrictStamp()) },
    { merge: true }
  );
};

export const showPollHiddenWords = async (
  teacherUid: string,
  sessionId: string,
  questionId: string
): Promise<void> => {
  await deleteDoc(hiddenWordsDoc(teacherUid, sessionId, questionId));
};
