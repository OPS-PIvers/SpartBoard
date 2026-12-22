import { MIN_CATEGORIES, parseCategorizeAnswer } from './quizCategorize';
import {
  calcFormulaProblem,
  calcModifiedProblem,
  calcLevel2Problem,
} from '@/utils/quizCalcProblem';
import {
  isFreeResponseType,
  type QuizBankSlot,
  type QuizOrderEntry,
  type QuizSection,
  type QuizQuestion,
  type VideoActivityClip,
  type VideoActivityNote,
  type VideoActivityQuestion,
} from '@/types';
import {
  multiAnswerCorrectOptions,
  multiAnswerOptions,
} from './quizMultiAnswer';
import { notScoredQuestionIds } from './quizSectionScoring';
import { blankTypeProblem } from './quizBlankTypes';

interface QuizCompletenessInput {
  title: string;
  questions: QuizQuestion[];
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
}

export const quizIncompleteReason = (
  { title, questions, bankSlots = [], order, sections }: QuizCompletenessInput,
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
  const unscored = notScoredQuestionIds({ order, sections });
  for (let i = 0; i < questions.length; i += 1) {
    const q = keyOptional(questions[i], unscored);
    if (!q.text.trim() && !q.promptAudio)
      return `Question ${i + 1}: text is required`;
    if (!isFreeResponseType(q.type) && !q.needsKey && !q.correctAnswer.trim())
      return `Question ${i + 1}: correct answer is required`;
    const maProblem = multiAnswerProblem(q);
    if (maProblem) return `Question ${i + 1}: ${maProblem}`;
    const sortProblem = categorizeProblem(q);
    if (sortProblem) return `Question ${i + 1}: ${sortProblem}`;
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

const keyOptional = (
  q: QuizQuestion,
  unscored: ReadonlySet<string>
): QuizQuestion =>
  unscored.has(q.id) && !q.correctAnswer.trim() ? { ...q, needsKey: true } : q;

const questionKeyProblem = (
  questions: QuizQuestion[],
  unscored: ReadonlySet<string>
): string | null => {
  for (let i = 0; i < questions.length; i += 1) {
    const q = keyOptional(questions[i], unscored);
    if (!q.text.trim() && !q.promptAudio)
      return `question ${i + 1} has no text`;
    if (!isFreeResponseType(q.type) && !q.needsKey && !q.correctAnswer.trim())
      return `question ${i + 1} has no correct answer`;
    const maProblem = multiAnswerProblem(q);
    if (maProblem) return `question ${i + 1}: ${maProblem}`;
    const sortProblem = categorizeProblem(q);
    if (sortProblem) return `question ${i + 1}: ${sortProblem}`;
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

const looseKey = (text: string): string =>
  text.toLowerCase().replace(/\s+/g, '');

export const categorizeAssignBlocker = (
  questions: QuizQuestion[]
): string | null => {
  for (let i = 0; i < questions.length; i += 1) {
    const problem = categorizeProblem(questions[i]);
    if (problem) return `question ${i + 1}: ${problem}`;
  }
  return null;
};

const categorizeProblem = (q: QuizQuestion): string | null => {
  if (q.type !== 'Categorize') return null;
  const names = (q.categories ?? []).map((c) => c.trim());
  if (names.length < MIN_CATEGORIES) return 'add at least two categories';
  if (names.some((c) => !c)) return 'name every category';
  if (new Set(names.map(looseKey)).size !== names.length)
    return 'give each category a different name';
  const pairs = parseCategorizeAnswer(q.correctAnswer);
  if (!q.needsKey && pairs.every((p) => !p.category))
    return 'put at least one card in a category';
  const cards = pairs.map((p) => looseKey(p.card));
  if (new Set(cards).size !== cards.length)
    return 'give each card different text';
  return null;
};

const multiAnswerProblem = (q: QuizQuestion): string | null => {
  if (q.type !== 'MA') return null;
  const right = multiAnswerCorrectOptions(q.correctAnswer);
  if (right.length === 0)
    return q.needsKey ? null : 'add at least one correct option';
  if (multiAnswerOptions(q).length < 2) return 'add at least two options';
  return null;
};

const maOptionHasPipe = (q: VideoActivityQuestion): boolean =>
  (q.incorrectAnswers ?? []).some((s) => s.includes('|'));

interface VideoActivityCompletenessInput {
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
}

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

export const quizAssignBlocker = ({
  questions,
  bankSlots = [],
  order,
  sections,
}: Omit<QuizCompletenessInput, 'title'>): string | null => {
  if (questions.length === 0 && bankSlots.length === 0)
    return 'it has no questions';
  return questionKeyProblem(
    questions,
    notScoredQuestionIds({ order, sections })
  );
};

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
