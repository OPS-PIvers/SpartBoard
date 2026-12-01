// Messages the preview card puts in the chat; each names the item so Claude can find it.
import type {
  FlashcardCardView,
  FlashcardsView,
  QuestionView,
  QuizView,
  RubricCriterionView,
  RubricView,
  VideoQuestionView,
  VideoView,
} from './types';

const MAX_ASK = 2000;
const PREFIX = 'From the preview card:';
export { MAX_ASK };

/** Collapses what the host refuses in a message: long runs of blank lines and spaces. */
export function cleanMessage(text: string): string {
  return text
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .replace(/[ \t]{65,}/g, ' ')
    .trim();
}

/** Seconds as m:ss, or h:mm:ss from an hour on. */
export function videoTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export const quizName = (v: QuizView) =>
  `the ${v.kind === 'quiz' ? 'quiz' : 'question bank'} "${v.title}" (${v.kind === 'quiz' ? 'quiz_id' : 'bank_id'} ${v.id})`;

export function questionMessage(
  v: QuizView,
  q: QuestionView,
  ask: string
): string {
  return cleanMessage(
    `${PREFIX} in ${quizName(v)}, change question ${q.n}: ${clip(ask.trim(), MAX_ASK)}`
  );
}

export function rubricDraftMessage(v: QuizView, q: QuestionView): string {
  return cleanMessage(
    `${PREFIX} draft a scoring rubric for question ${q.n} of ${quizName(v)} and attach it to that question. Ask me anything you need first. The question reads: "${clip(q.text, 400)}"`
  );
}

export function wholeQuizMessage(v: QuizView, ask: string): string {
  return cleanMessage(
    `${PREFIX} change ${quizName(v)}: ${clip(ask.trim(), MAX_ASK)}`
  );
}

export function criterionMessage(
  v: RubricView,
  c: RubricCriterionView,
  ask: string
): string {
  return cleanMessage(
    `${PREFIX} in the rubric "${v.title}" (rubric_id ${v.rubric_id}), change the "${c.name}" criterion: ${clip(ask.trim(), MAX_ASK)}`
  );
}

export function wholeRubricMessage(v: RubricView, ask: string): string {
  return cleanMessage(
    `${PREFIX} change the rubric "${v.title}" (rubric_id ${v.rubric_id}): ${clip(ask.trim(), MAX_ASK)}`
  );
}

export function flashcardMessage(
  v: FlashcardsView,
  card: FlashcardCardView,
  ask: string
): string {
  return cleanMessage(
    `${PREFIX} in the flashcard set "${v.title}" (set_id ${v.set_id}), change card ${card.n} ("${clip(card.term, 80)}"): ${clip(ask.trim(), MAX_ASK)}`
  );
}

export function wholeSetMessage(v: FlashcardsView, ask: string): string {
  return cleanMessage(
    `${PREFIX} change the flashcard set "${v.title}" (set_id ${v.set_id}): ${clip(ask.trim(), MAX_ASK)}`
  );
}

export function videoQuestionMessage(
  v: VideoView,
  q: VideoQuestionView,
  ask: string
): string {
  return cleanMessage(
    `${PREFIX} in the video activity "${v.title}" (activity_id ${v.activity_id}), change question ${q.n} at ${videoTime(q.timestamp_seconds)}: ${clip(ask.trim(), MAX_ASK)}`
  );
}

export function wholeVideoMessage(v: VideoView, ask: string): string {
  return cleanMessage(
    `${PREFIX} change the video activity "${v.title}" (activity_id ${v.activity_id}): ${clip(ask.trim(), MAX_ASK)}`
  );
}
