import type { PaperTranscriptState, QuizQuestion } from '@/types';
import { groupAnswersByOption } from '@/utils/quizQuestionDrilldown';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import { formatQuizAnswerText } from '@/utils/assignmentExportShared';
import { gradingPaperTranscript } from '@/utils/paperWritten';

export interface AnswerDistributionRow {
  label: string;
  count: number;
  isCorrect: boolean;
}

export interface AnswerDistribution {
  totalAnswered: number;
  rows: AnswerDistributionRow[];
}

type DistributionQuestion = Pick<
  QuizQuestion,
  'type' | 'correctAnswer' | 'incorrectAnswers'
>;

export function distributionFromAnswers<Q extends DistributionQuestion>(
  question: Q,
  answers: readonly string[],
  gradeAnswer: (q: Q, answer: string) => { isCorrect: boolean }
): AnswerDistribution {
  const entries = answers.map((answer) => ({ answer, item: answer }));
  return {
    totalAnswered: entries.length,
    rows: groupAnswersByOption(question, entries).map((g) => ({
      label:
        question.type === 'MA'
          ? g.label
          : formatQuizAnswerText(question, { answer: g.label }),
      count: g.items.length,
      isCorrect:
        g.isKey ??
        [g.label, ...g.items].some((a) => gradeAnswer(question, a).isCorrect),
    })),
  };
}

export function buildDistribution<
  Q extends DistributionQuestion & { id: string },
  R extends {
    answers: readonly {
      questionId: string;
      answer: string;
      paperTranscript?: PaperTranscriptState;
      paperScanId?: string;
    }[];
    paperBatchId?: string;
    paperWrittenBatchId?: string;
  },
>(
  question: Q,
  responses: readonly R[],
  gradeAnswer: (q: Q, answer: string) => { isCorrect: boolean },
  gradeForResponse?: (response: R, answer: string) => boolean
): AnswerDistribution {
  const answers: string[] = [];
  const rightAnswers = new Set<string>();
  for (const r of responses) {
    const ans = r.answers.find((a) => a.questionId === question.id);
    if (!ans) continue;
    const state = gradingPaperTranscript(question, r, ans);
    if (state === 'pending' || state === 'image') continue;
    answers.push(ans.answer);
    if (gradeForResponse?.(r, ans.answer))
      rightAnswers.add(normalizeAnswer(ans.answer));
  }
  if (!gradeForResponse) {
    return distributionFromAnswers(question, answers, gradeAnswer);
  }
  return distributionFromAnswers(question, answers, (_q, label) => ({
    isCorrect: rightAnswers.has(normalizeAnswer(label)),
  }));
}
