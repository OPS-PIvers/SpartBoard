import type {
  QuizPublicQuestion,
  QuizResponseAnswer,
  QuizSession,
} from '@/types';
import { partLetters } from './quizPartGroups';
import { isTeacherScored } from './quizTeacherScored';
import { cleanBlankAnswer } from './quizFibBlanks';

export function reviewStepActive(
  session: Pick<QuizSession, 'reviewStep' | 'sessionMode'>
): boolean {
  return session.reviewStep === true && session.sessionMode === 'student';
}

export function hasAnswerContent(
  type: QuizPublicQuestion['type'],
  raw: string | null | undefined
): boolean {
  if (!raw) return false;
  if (type === 'FIB') return cleanBlankAnswer(raw) !== '';
  if (type === 'Matching')
    return raw.split('|').some((pair) => {
      const sep = pair.indexOf(':');
      return sep >= 0 && pair.slice(sep + 1).trim() !== '';
    });
  return raw.trim() !== '';
}

export type ReviewStatus = 'answered' | 'unanswered' | 'locked' | 'teacher';

export interface ReviewRow {
  id: string;
  index: number;
  text: string;
  status: ReviewStatus;
  marked: boolean;
  part?: string;
}

export function reviewRows(
  questions: readonly Pick<
    QuizPublicQuestion,
    'id' | 'type' | 'text' | 'partGroup' | 'teacherScored'
  >[],
  answers: readonly Pick<
    QuizResponseAnswer,
    'questionId' | 'answer' | 'artifacts'
  >[],
  pending: Readonly<Record<string, string>>,
  marked: ReadonlySet<string>,
  isLocked: (questionId: string) => boolean
): ReviewRow[] {
  const letters = partLetters(questions);
  return questions.map((q, index) => {
    const saved = answers.filter((a) => a.questionId === q.id);
    const answered =
      q.id in pending
        ? hasAnswerContent(q.type, pending[q.id])
        : saved.some(
            (a) =>
              hasAnswerContent(q.type, a.answer) ||
              (a.artifacts?.length ?? 0) > 0
          );
    return {
      id: q.id,
      index,
      text: q.text,
      status: isLocked(q.id)
        ? 'locked'
        : isTeacherScored(q)
          ? 'teacher'
          : answered
            ? 'answered'
            : 'unanswered',
      marked: marked.has(q.id),
      ...(letters.has(q.id) ? { part: letters.get(q.id) } : {}),
    };
  });
}

export function reviewCounts(rows: readonly ReviewRow[]) {
  return {
    answered: rows.filter((r) => r.status === 'answered').length,
    unanswered: rows.filter((r) => r.status === 'unanswered').length,
    marked: rows.filter((r) => r.marked).length,
  };
}
