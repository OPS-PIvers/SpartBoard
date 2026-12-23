import { notScoredQuestionIds } from '@/utils/quizSectionScoring';
import type {
  QuizData,
  QuizOrderEntry,
  QuizQuestion,
  QuizSession,
  QuizSessionBankSlot,
  QuizStimulus,
  ReviewBoardRankLimit,
  ReviewLaunchSettings,
} from '@/types';
import {
  drawServedQuestionIds,
  quizHasBankSlots,
  quizOrder,
  resolveQuizAssignment,
  type BankContent,
  type RandomIndex,
} from '@/utils/questionBanks';
import { questionNeedsManualGrading } from '@/utils/quizScoreOnSubmit';
import { partMembers } from '@/utils/quizPartGroups';
import { sectionOfQuestion } from '@/utils/quizSections';

export const DEFAULT_REVIEW_LAUNCH_SETTINGS: ReviewLaunchSettings = {
  sessionMode: 'teacher',
  sessionOptions: {
    tabWarningsEnabled: true,
    blockCopyPaste: false,
    showResultToStudent: true,
    showCorrectAnswerToStudent: true,
    showCorrectOnBoard: true,
    shuffleAnswerOptions: true,
    speedBonusEnabled: true,
    streakBonusEnabled: true,
    showPodiumBetweenQuestions: true,
    soundEffectsEnabled: true,
    boardRankLimit: 5,
  },
};

function withoutLostPartGates(
  kept: QuizQuestion[],
  all: readonly QuizQuestion[]
): QuizQuestion[] {
  const keptIds = new Set(kept.map((q) => q.id));
  return kept.map((q) => {
    if (!q.needsPartA) return q;
    const partA = partMembers(all, q.partGroup)[0];
    if (!partA || keptIds.has(partA.id)) return q;
    const { needsPartA: _gate, ...rest } = q;
    void _gate;
    return rest;
  });
}

export interface PreparedReviewQuiz {
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  order?: QuizOrderEntry[];
  sections?: QuizData['sections'];
  skippedCount: number;
}

export function countUnscoredQuestions(
  questions: readonly Pick<QuizQuestion, 'type' | 'recording'>[]
): number {
  return questions.filter(questionNeedsManualGrading).length;
}

export function prepareReviewQuiz(
  quiz: QuizData,
  banks: ReadonlyMap<string, BankContent> | null,
  randomIndex?: RandomIndex
): PreparedReviewQuiz {
  let questions = quiz.questions;
  let all = quiz.questions;
  let stimuli = quiz.stimuli;
  let order = quiz.order;
  if (quizHasBankSlots(quiz)) {
    const resolved = resolveQuizAssignment(quiz, banks ?? new Map());
    const drawn = drawServedQuestionIds(
      resolved.questions.map((q) => q.id),
      resolved.sessionSlots,
      randomIndex
    );
    const drawnSet = new Set(drawn);
    const slotDraws = new Map(
      resolved.sessionSlots.map((slot) => [
        slot.id,
        drawn.filter((id) => slot.poolQuestionIds.includes(id)),
      ])
    );
    order = quizOrder(quiz).flatMap((entry): QuizOrderEntry[] =>
      entry.kind === 'slot'
        ? (slotDraws.get(entry.id) ?? []).map((id) => ({
            kind: 'question',
            id,
          }))
        : [entry]
    );
    all = resolved.questions;
    const byId = new Map(resolved.questions.map((q) => [q.id, q]));
    questions = order.flatMap((entry) => {
      const q = entry.kind === 'question' ? byId.get(entry.id) : undefined;
      return q && drawnSet.has(q.id) ? [q] : [];
    });
    stimuli = resolved.stimuli;
  }
  const unscored = notScoredQuestionIds({
    order,
    sections: quiz.sections,
  });
  const playable = questions.filter(
    (q) => !questionNeedsManualGrading(q) && !unscored.has(q.id)
  );
  const playableIds = new Set(playable.map((q) => q.id));
  return {
    questions: withoutLostPartGates(playable, all),
    ...(stimuli ? { stimuli } : {}),
    ...(order
      ? {
          order: order.filter(
            (e) => e.kind !== 'question' || playableIds.has(e.id)
          ),
        }
      : {}),
    ...(quiz.sections?.length
      ? {
          sections: quiz.sections.map((section) => {
            const copy = { ...section };
            delete copy.chooseCount;
            return copy;
          }),
        }
      : {}),
    skippedCount: questions.length - playable.length,
  };
}

export const GAME_MINUTE_CHOICES = [3, 5, 10, 15, 20] as const;
export const DEFAULT_GAME_MINUTES = 10;
export const MAX_GAME_MINUTES = 90;

export function clampGameMinutes(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value))
    return DEFAULT_GAME_MINUTES;
  return Math.min(MAX_GAME_MINUTES, Math.max(1, Math.round(value)));
}

export interface PreparedReviewGame {
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  bankSlots?: QuizSessionBankSlot[];
  skippedCount: number;
}

export function prepareReviewGame(
  quiz: QuizData,
  banks: ReadonlyMap<string, BankContent> | null
): PreparedReviewGame {
  const hasSlots = quizHasBankSlots(quiz);
  const resolved = hasSlots
    ? resolveQuizAssignment(quiz, banks ?? new Map())
    : null;
  const all = resolved ? resolved.questions : quiz.questions;
  const questions = withoutLostPartGates(
    all.filter((q) => !questionNeedsManualGrading(q)),
    all
  );
  const playable = new Set(questions.map((q) => q.id));
  if (!resolved) {
    return {
      questions,
      ...(quiz.stimuli ? { stimuli: quiz.stimuli } : {}),
      skippedCount: all.length - questions.length,
    };
  }
  const poolIds = new Set(
    resolved.sessionSlots.flatMap((slot) => slot.poolQuestionIds)
  );
  const bankSlots = resolved.sessionSlots.flatMap((slot) => {
    const pool = slot.poolQuestionIds.filter((id) => playable.has(id));
    if (pool.length === 0) return [];
    const firstIndex = questions.findIndex((q) => pool.includes(q.id));
    const position = questions
      .slice(0, firstIndex)
      .filter((q) => !poolIds.has(q.id)).length;
    return [
      {
        ...slot,
        poolQuestionIds: pool,
        count: Math.min(slot.count, pool.length),
        position,
      },
    ];
  });
  const fixedSkipped = quiz.questions.filter(
    (q) => !poolIds.has(q.id) && questionNeedsManualGrading(q)
  ).length;
  return {
    questions,
    stimuli: resolved.stimuli,
    ...(bankSlots.length > 0 ? { bankSlots } : {}),
    skippedCount: fixedSkipped,
  };
}

export function boardRankRows(limit: ReviewBoardRankLimit | undefined): number {
  if (limit === undefined) return 3;
  return limit === 'all' ? Number.POSITIVE_INFINITY : limit;
}

export function rankOrdinal(rank: number): string {
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

export function sectionStartingAt(
  session: Pick<QuizSession, 'sections'>,
  questionId: string | undefined
) {
  if (!questionId || !session.sections?.length) return undefined;
  const section = sectionOfQuestion(session.sections, questionId);
  return section?.questionIds[0] === questionId ? section : undefined;
}
