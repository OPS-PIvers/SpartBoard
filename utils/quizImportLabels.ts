import type { QuizData, QuizQuestion } from '@/types';
import { stripPromptFormat } from '@/utils/promptFormat';

export function quotedParagraphsLabel(
  question: QuizQuestion,
  stimuli: QuizData['stimuli']
): string {
  const ref = question.passageRef;
  if (!ref || !stimuli?.some((s) => s.id === ref.stimulusId)) return '';
  return ref.from === ref.to
    ? `Quotes paragraph ${ref.from}`
    : `Quotes paragraphs ${ref.from} to ${ref.to}`;
}

export const importTypeLabel = (
  question: QuizQuestion,
  usual: string
): string =>
  question.teacherScored
    ? 'Teacher scored'
    : question.type === 'MA' && question.selectCount
      ? `Select ${question.selectCount}`
      : usual;

export const hasFormatMarks = (text: string): boolean =>
  stripPromptFormat(text) !== text;
