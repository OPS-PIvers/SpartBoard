import type { QuizQuestion } from '@/types';

const SEARCH_TEXT_MAX_CHARS = 2000;

export function buildQuizSearchText(questions: QuizQuestion[]): string {
  return questions
    .map((q) => q.text)
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, SEARCH_TEXT_MAX_CHARS);
}

export function quizQuestionDedupeKey(q: QuizQuestion): string {
  const norm = (s: string): string => s.trim().toLowerCase();
  const incorrect = (q.incorrectAnswers ?? []).map(norm).sort();
  return JSON.stringify([
    q.type,
    norm(q.text ?? ''),
    norm(String(q.correctAnswer ?? '')),
    incorrect,
  ]);
}
