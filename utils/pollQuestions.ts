import type { PollConfig, PollOption, PollQuestion } from '@/types';

export const MAX_POLL_QUESTIONS = 20;

const LEGACY_QUESTION_ID = 'q-1';

export const getPollQuestions = (config: PollConfig): PollQuestion[] => {
  if (Array.isArray(config.questions) && config.questions.length > 0) {
    return config.questions;
  }
  return [
    {
      id: LEGACY_QUESTION_ID,
      question: config.question ?? 'Vote Now!',
      options: Array.isArray(config.options) ? config.options : [],
    },
  ];
};

export const clampQuestionIndex = (
  index: number | undefined,
  count: number
): number => {
  if (count <= 0 || !Number.isInteger(index)) return 0;
  return Math.min(Math.max(index as number, 0), count - 1);
};

export const getCurrentQuestion = (config: PollConfig): PollQuestion => {
  const questions = getPollQuestions(config);
  return questions[
    clampQuestionIndex(config.currentQuestionIndex, questions.length)
  ];
};

export const withPollQuestions = <T extends PollConfig>(
  config: T,
  questions: PollQuestion[]
): T => {
  const next: T = {
    ...config,
    questions,
    currentQuestionIndex: clampQuestionIndex(
      config.currentQuestionIndex,
      questions.length
    ),
  };
  delete next.question;
  delete next.options;
  return next;
};

export const withQuestionAt = <T extends PollConfig>(
  config: T,
  index: number,
  question: PollQuestion
): T =>
  withPollQuestions(
    config,
    getPollQuestions(config).map((q, i) => (i === index ? question : q))
  );

export const makeEmptyPollQuestion = (label = ''): PollQuestion => ({
  id: crypto.randomUUID(),
  question: label,
  options: [
    { id: crypto.randomUUID(), label: 'Option A', votes: 0 },
    { id: crypto.randomUUID(), label: 'Option B', votes: 0 },
  ],
});

export const withVotesReset = (config: PollConfig): PollConfig =>
  withPollQuestions(
    {
      ...config,
      ...(config.hideResults ? { revealedQuestionIds: [] } : {}),
      ...(config.answerShownQuestionIds?.length
        ? { answerShownQuestionIds: [] }
        : {}),
    },
    getPollQuestions(config).map((q) => ({
      ...q,
      options: q.options.map((o) => ({ ...o, votes: 0 })),
    }))
  );

export const SCALE_SIZES = [5, 10] as const;

export const isScaleQuestion = (q: Pick<PollQuestion, 'kind'>): boolean =>
  q.kind === 'scale';

export const isTextQuestion = (q: Pick<PollQuestion, 'kind'>): boolean =>
  q.kind === 'words' || q.kind === 'text';

export const MAX_POLL_TEXT = 280;
export const MAX_POLL_WORDS_TEXT = 40;

export const makeScaleOptions = (size: number): PollOption[] =>
  Array.from({ length: size }, (_, i) => ({
    id: crypto.randomUUID(),
    label: String(i + 1),
    votes: 0,
  }));

export const scaleAverage = (counts: readonly number[]): number | null => {
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total === 0) return null;
  return counts.reduce((sum, n, i) => sum + n * (i + 1), 0) / total;
};
