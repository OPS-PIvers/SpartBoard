import {
  calcFormulaProblem,
  calcModifiedProblem,
  calcLevel2Problem,
} from '@/utils/quizCalcProblem';
import {
  isFreeResponseType,
  type QuizBankSlot,
  type QuizQuestion,
  type VideoActivityClip,
  type VideoActivityNote,
  type VideoActivityQuestion,
} from '@/types';
import {
  multiAnswerCorrectOptions,
  multiAnswerOptions,
} from './quizMultiAnswer';
import { blankTypeProblem } from './quizBlankTypes';

/**
 * Two levels of check. `…IncompleteReason` is the editor's nudge: everything
 * that should be filled in before the work is worth handing out. `…Blocker` is
 * the assign-time gate, and is deliberately narrower — only what leaves a
 * student stuck or breaks auto-grading. Autosave means an unfinished draft is
 * now a normal resting state, so assign can no longer assume completeness
 * simply because something was saved.
 */

interface QuizCompletenessInput {
  title: string;
  questions: QuizQuestion[];
  bankSlots?: QuizBankSlot[];
}

export const quizIncompleteReason = (
  { title, questions, bankSlots = [] }: QuizCompletenessInput,
  isBank = false
): string | null => {
  if (!title.trim())
    return isBank ? 'Bank title is required' : 'Quiz title is required';
  if (questions.length === 0 && bankSlots.length === 0)
    return 'Add at least one question';
  const emptySlot = bankSlots.find(
    (s) => s.mode === 'random' && (s.count ?? 0) < 1
  );
  if (emptySlot)
    return `"${emptySlot.bankTitle}" draws 0 questions. Set how many to draw or remove the slot.`;
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (!q.text.trim() && !q.promptAudio)
      return `Question ${i + 1}: text is required`;
    // Free-response questions have no correct answer — they are manually
    // graded after the quiz closes. A `needsKey` question saves without one
    // on purpose (D7).
    if (!isFreeResponseType(q.type) && !q.needsKey && !q.correctAnswer.trim())
      return `Question ${i + 1}: correct answer is required`;
    const maProblem = multiAnswerProblem(q);
    if (maProblem) return `Question ${i + 1}: ${maProblem}`;
    const blankProblem = blankTypeProblem(q);
    if (blankProblem) return `Question ${i + 1}: ${blankProblem}`;
    const calcProblem =
      q.type === 'FIB' && q.calc
        ? (calcFormulaProblem(q.calc) ??
          calcModifiedProblem(q.calc, q.modifiedText, q.text) ??
          calcLevel2Problem(q))
        : null;
    if (calcProblem) return `Question ${i + 1}: ${calcProblem}`;
  }
  return null;
};

/** Shared by the editor notice and the assign gate. */
const questionKeyProblem = (questions: QuizQuestion[]): string | null => {
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (!q.text.trim() && !q.promptAudio)
      return `question ${i + 1} has no text`;
    if (!isFreeResponseType(q.type) && !q.needsKey && !q.correctAnswer.trim())
      return `question ${i + 1} has no correct answer`;
    const maProblem = multiAnswerProblem(q);
    if (maProblem) return `question ${i + 1}: ${maProblem}`;
    const blankProblem = blankTypeProblem(q);
    if (blankProblem) return `question ${i + 1}: ${blankProblem}`;
    const calcProblem =
      q.type === 'FIB' && q.calc
        ? (calcFormulaProblem(q.calc) ??
          calcModifiedProblem(q.calc, q.modifiedText, q.text) ??
          calcLevel2Problem(q))
        : null;
    if (calcProblem) return `question ${i + 1}: ${calcProblem}`;
  }
  return null;
};

/** Choose-all questions need a correct option and at least two options overall. */
const multiAnswerProblem = (q: QuizQuestion): string | null => {
  if (q.type !== 'MA') return null;
  const right = multiAnswerCorrectOptions(q.correctAnswer);
  if (right.length === 0)
    return q.needsKey ? null : 'add at least one correct option';
  if (multiAnswerOptions(q).length < 2) return 'add at least two options';
  return null;
};

/** MA answers are |-joined for grading, so an option containing | is misgraded. */
const maOptionHasPipe = (q: VideoActivityQuestion): boolean =>
  (q.incorrectAnswers ?? []).some((s) => s.includes('|'));

interface VideoActivityCompletenessInput {
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
}

/** Index of the first stop students would never reach inside the clip. */
const firstQuestionOutsideClip = (
  questions: { timestamp: number }[],
  clip: VideoActivityClip | undefined
): number => {
  if (!clip) return -1;
  return questions.findIndex(
    (q) =>
      (clip.start !== undefined && q.timestamp < clip.start) ||
      (clip.end !== undefined && q.timestamp > clip.end)
  );
};

export const videoActivityIncompleteReason = ({
  title,
  youtubeUrl,
  questions,
  clip,
  notes = [],
}: VideoActivityCompletenessInput): string | null => {
  if (!title.trim()) return 'Activity title is required';
  if (!youtubeUrl.trim()) return 'YouTube URL is required';
  if (questions.length === 0) return 'Add at least one question';
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (!q.text.trim()) return `Question ${i + 1}: text is required`;
    const type = q.type ?? 'MC';
    if (type === 'MA') {
      const correctCount = q.correctAnswer
        .split('|')
        .map((s) => s.trim())
        .filter((s) => s.length > 0).length;
      const incorrectCount = (q.incorrectAnswers ?? []).filter(
        (s) => s.trim().length > 0
      ).length;
      if (correctCount + incorrectCount === 0)
        return `Question ${i + 1}: add at least one option`;
      if (correctCount === 0 && !q.needsKey)
        return `Question ${i + 1}: select at least one correct option`;
      if (maOptionHasPipe(q))
        return `Question ${i + 1}: option text cannot contain the | character`;
    } else if (type !== 'SA' && !q.needsKey && !q.correctAnswer.trim()) {
      // An imported question without its key saves; Assign stays shut (D32).
      return `Question ${i + 1}: correct answer is required`;
    }
  }
  const outside = firstQuestionOutsideClip(questions, clip);
  if (outside >= 0)
    return `Question ${outside + 1} is outside the start and end times`;
  const blankNote = notes.findIndex((n) => !n.text.trim());
  if (blankNote >= 0) return `Note ${blankNote + 1}: text is required`;
  const noteOutside = firstQuestionOutsideClip(notes, clip);
  if (noteOutside >= 0)
    return `Note ${noteOutside + 1} is outside the start and end times`;
  return null;
};

/** Assign-time gate: a question students cannot answer or the grader cannot score. */
export const quizAssignBlocker = ({
  questions,
  bankSlots = [],
}: Pick<QuizCompletenessInput, 'questions' | 'bankSlots'>): string | null => {
  if (questions.length === 0 && bankSlots.length === 0)
    return 'it has no questions';
  return questionKeyProblem(questions);
};

/**
 * Assign-time gate for an activity. Unlike a quiz, one with no questions is a
 * legitimate watch-only assignment, so only broken questions block.
 */
export const videoActivityAssignBlocker = ({
  youtubeUrl,
  questions,
}: Pick<VideoActivityCompletenessInput, 'youtubeUrl' | 'questions'>):
  string | null => {
  if (!youtubeUrl?.trim()) return 'it has no video';
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (!q.text.trim()) return `question ${i + 1} has no text`;
    const type = q.type ?? 'MC';
    // A short answer has no key: the teacher marks it.
    if (type === 'SA') continue;
    const answered =
      type === 'MA'
        ? q.correctAnswer.split('|').some((s) => s.trim().length > 0)
        : q.correctAnswer.trim().length > 0;
    if (!answered) return `question ${i + 1} has no correct answer`;
    if (type === 'MA' && maOptionHasPipe(q))
      return `question ${i + 1} has an option containing the | character`;
  }
  return null;
};
