import { publicLevel2 } from '@/utils/quizPublicLevel2';
import { isAnswerKeyboard } from '@/config/studentKeyboards';
import { alignedOrderingImages } from '@/utils/quizOrderingImages';
import {
  imagesForLabels,
  publicImageOnlyAnswers,
} from '@/utils/quizAnswerImages';
import { stripRubricExamples } from '@/utils/rubricGuide';
import {
  QuizQuestion,
  Rubric,
  QuizPublicQuestion,
  QuestionTranslation,
  LocalizedQuestionStrings,
  isFreeResponseType,
} from '@/types';
import { normalizeRecordingConfig } from '@/config/quizRecordingDefaults';
import { isTranslatableQuestionType } from '@/config/quizTranslation';
import {
  categoriesOf,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import { multiAnswerOptions } from '@/utils/quizMultiAnswer';
import { selectLimit } from '@/utils/quizSelectCount';
import {
  keepsOptionOrder,
  permutationLike,
  rowsFromQuestion,
  singleChoiceOptions,
} from '@/utils/quizChoiceRows';
import { isTeacherScored } from '@/utils/quizTeacherScored';
import { isInvalidWordRange } from '@/utils/wordLimit';
import { publicBlankFields } from '@/utils/quizBlankTypes';
import { fibBlankCount, isMultiBlank } from '@/utils/quizFibBlanks';

function randomPermutation(length: number): number[] {
  const result = Array.from({ length }, (_, i) => i);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function permuteAligned(
  source: string[] | undefined,
  expectedLength: number,
  permutation: number[]
): string[] | undefined {
  if (!source || source.length !== expectedLength) return undefined;
  return permutation.map((i) => source[i]);
}

const hasDuplicates = (a: string[]) => new Set(a).size !== a.length;

function introducesAmbiguity(
  labels: string[] | undefined,
  english: string[]
): boolean {
  return !!labels && hasDuplicates(labels) && !hasDuplicates(english);
}

function carriesDelimiter(
  labels: string[] | undefined,
  chars: string
): boolean {
  return !!labels && labels.some((s) => [...chars].some((c) => s.includes(c)));
}

function rubricForScoredResults(rubric: Rubric): Rubric {
  return {
    id: rubric.id,
    title: rubric.title,
    createdAt: rubric.createdAt,
    updatedAt: rubric.updatedAt,
    ...(rubric.totalPoints !== undefined && {
      totalPoints: rubric.totalPoints,
    }),
    ...(rubric.scale !== undefined && { scale: rubric.scale }),
    criteria: (rubric.criteria ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      levels: (c.levels ?? []).map((l) => ({
        id: l.id,
        label: l.label,
        points: l.points,
      })),
      ...(c.guide && { guide: {} }),
    })),
  };
}

export const projectRubricForStudents = (rubric: Rubric, hidden: boolean) =>
  hidden ? rubricForScoredResults(rubric) : stripRubricExamples(rubric);

function choicePermutation(q: QuizQuestion, english: string[]): number[] {
  if (!keepsOptionOrder(q)) return randomPermutation(english.length);
  return permutationLike(
    english,
    rowsFromQuestion(q).map((r) => r.text)
  );
}

function addWritingFields(base: QuizPublicQuestion, q: QuizQuestion): void {
  if (q.placeholder) base.placeholder = q.placeholder;
  if (q.minWords && q.minWords > 0) base.minWords = q.minWords;
  if (q.maxWords && q.maxWords > 0) base.maxWords = q.maxWords;
  if (
    q.enforceWordLimit &&
    (base.minWords || base.maxWords) &&
    !isInvalidWordRange(base.minWords, base.maxWords)
  ) {
    base.enforceWordLimit = true;
  }
  if (q.noSpellCheck === true) base.noSpellCheck = true;
}

export function toPublicQuestion(
  q: QuizQuestion,
  translations?: Record<string, QuestionTranslation>
): QuizPublicQuestion {
  const entries = isTranslatableQuestionType(q.type)
    ? Object.entries(translations ?? {})
    : [];
  const localized: Record<string, LocalizedQuestionStrings> = {};
  for (const [loc, tr] of entries) localized[loc] = { text: tr.text };
  const base: QuizPublicQuestion = {
    id: q.id,
    type: q.type,
    text: q.text,
    timeLimit: q.timeLimit,
  };
  if (q.targets?.length) base.targets = q.targets.map((t) => ({ ...t }));
  if (q.modifiedText?.trim()) base.modifiedText = q.modifiedText.trim();
  if (q.promptAudio?.driveFileId) base.promptAudio = { ...q.promptAudio };
  if (
    (q.type === 'FIB' || isFreeResponseType(q.type)) &&
    !isTeacherScored(q) &&
    isAnswerKeyboard(q.answerKeyboard)
  )
    base.answerKeyboard = q.answerKeyboard;
  if (q.type === 'FIB' && q.calc?.variables.length) {
    base.calcVariables = q.calc.variables.map((v) => ({ ...v }));
    base.calcSeed = q.calc.seed;
  }
  if (q.partGroup) base.partGroup = q.partGroup;
  if (q.partGroup && q.needsPartA) base.needsPartA = true;
  if (keepsOptionOrder(q)) base.keepOptionOrder = true;
  if (q.type === 'MC') {
    const english = singleChoiceOptions(q);
    const permutation = choicePermutation(q, english);
    base.choices = permutation.map((i) => english[i]);
    const images = imagesForLabels(base.choices, q.answerImages);
    if (images) base.choiceImages = images;
    for (const [loc, tr] of entries) {
      const choices = permuteAligned(tr.choices, english.length, permutation);
      if (choices && !introducesAmbiguity(choices, english))
        localized[loc].choices = choices;
    }
  } else if (q.type === 'MA') {
    const english = multiAnswerOptions(q);
    const permutation = choicePermutation(q, english);
    base.choices = permutation.map((i) => english[i]);
    const images = imagesForLabels(base.choices, q.answerImages);
    if (images) base.choiceImages = images;
    const limit = selectLimit(q, english.length);
    if (limit) base.selectCount = limit;
    for (const [loc, tr] of entries) {
      const choices = permuteAligned(tr.choices, english.length, permutation);
      if (
        choices &&
        !carriesDelimiter(choices, '|') &&
        !introducesAmbiguity(choices, english)
      )
        localized[loc].choices = choices;
    }
  } else if (q.type === 'Matching') {
    const pairs = q.correctAnswer.split('|').map((p) => {
      const sep = p.indexOf(':');
      if (sep < 0) return { left: p, right: '' };
      return { left: p.slice(0, sep), right: p.slice(sep + 1) };
    });
    const distractors = (q.matchingDistractors ?? []).filter(Boolean);
    base.matchingLeft = pairs.map((p) => p.left);
    const englishRight = [...pairs.map((p) => p.right), ...distractors];
    const permutation = randomPermutation(englishRight.length);
    base.matchingRight = permutation.map((i) => englishRight[i]);
    const leftImages = imagesForLabels(base.matchingLeft, q.matchingTermImages);
    if (leftImages) base.matchingLeftImages = leftImages;
    const rightImages = imagesForLabels(base.matchingRight, q.answerImages);
    if (rightImages) base.matchingRightImages = rightImages;
    for (const [loc, tr] of entries) {
      const englishLeft = pairs.map((p) => p.left);
      const left = permuteAligned(
        tr.matchingLeft,
        pairs.length,
        pairs.map((_, i) => i)
      );
      const mergedLabels = tr.matchingRight
        ? [...tr.matchingRight, ...(tr.matchingDistractors ?? [])]
        : undefined;
      const right = permuteAligned(
        mergedLabels,
        englishRight.length,
        permutation
      );
      const unsafeMatching =
        carriesDelimiter(left, ':|') ||
        carriesDelimiter(right, ':|') ||
        introducesAmbiguity(left, englishLeft) ||
        introducesAmbiguity(right, englishRight);
      if (!unsafeMatching) {
        if (left) localized[loc].matchingLeft = left;
        if (right) localized[loc].matchingRight = right;
      }
    }
  } else if (q.type === 'Categorize') {
    const english = parseCategorizeAnswer(q.correctAnswer).map((p) => p.card);
    const categories = categoriesOf(q).map((c) => c.trim());
    const permutation = randomPermutation(english.length);
    base.categories = categories;
    base.categoryCards = permutation.map((i) => english[i]);
    const images = imagesForLabels(base.categoryCards, q.answerImages);
    if (images) base.categoryCardImages = images;
    for (const [loc, tr] of entries) {
      const cards = permuteAligned(
        tr.categoryCards,
        english.length,
        permutation
      );
      const names =
        tr.categories?.length === categories.length ? tr.categories : undefined;
      if (
        carriesDelimiter(cards, ':|') ||
        carriesDelimiter(names, '|') ||
        introducesAmbiguity(cards, english) ||
        introducesAmbiguity(names, categories)
      )
        continue;
      if (cards) localized[loc].categoryCards = cards;
      if (names) localized[loc].categories = names;
    }
  } else if (q.type === 'Ordering') {
    const english = q.correctAnswer.split('|');
    const permutation = randomPermutation(english.length);
    base.orderingItems = permutation.map((i) => english[i]);
    const images = alignedOrderingImages(q.orderingImages, english.length);
    if (images) base.orderingImages = permutation.map((i) => images[i]);
    for (const [loc, tr] of entries) {
      const items = permuteAligned(
        tr.orderingItems,
        english.length,
        permutation
      );
      if (
        items &&
        !carriesDelimiter(items, '|') &&
        !introducesAmbiguity(items, english)
      )
        localized[loc].orderingItems = items;
    }
  } else if (isFreeResponseType(q.type)) {
    if (isTeacherScored(q)) base.teacherScored = true;
    else addWritingFields(base, q);
    if (q.points && q.points > 0) base.points = q.points;
    const hideRubric = q.rubricVisibleToStudents !== true;
    if (q.rubricSnapshot) {
      base.rubricSnapshot = projectRubricForStudents(
        q.rubricSnapshot,
        hideRubric
      );
      if (hideRubric) base.rubricHidden = true;
      if (q.modifiedRubricSnapshot)
        base.modifiedRubricSnapshot = projectRubricForStudents(
          q.modifiedRubricSnapshot,
          hideRubric
        );
    }
    for (const [loc, tr] of entries) {
      if (base.placeholder && tr.placeholder)
        localized[loc].placeholder = tr.placeholder;
      if (base.rubricSnapshot && tr.rubricSnapshot)
        localized[loc].rubricSnapshot = projectRubricForStudents(
          tr.rubricSnapshot,
          hideRubric
        );
    }
  }
  if (isMultiBlank(q)) base.blankCount = fibBlankCount(q);
  if (q.type === 'FIB') Object.assign(base, publicBlankFields(q));
  const imageOnly = publicImageOnlyAnswers(q.imageOnlyAnswers, [
    { labels: base.choices ?? [], images: base.choiceImages },
    { labels: base.matchingLeft ?? [], images: base.matchingLeftImages },
    { labels: base.matchingRight ?? [], images: base.matchingRightImages },
    { labels: base.orderingItems ?? [], images: base.orderingImages },
  ]);
  if (imageOnly) base.imageOnlyAnswers = imageOnly;
  if (q.stimulusIds && q.stimulusIds.length > 0) {
    base.stimulusIds = [...q.stimulusIds];
  }
  if (q.passageRef) base.passageRef = { ...q.passageRef };
  if (q.modifiedStimulusIds?.length)
    base.modifiedStimulusIds = [...q.modifiedStimulusIds];
  if (q.modifiedPromptAudio?.driveFileId)
    base.modifiedPromptAudio = { ...q.modifiedPromptAudio };
  const level2 = publicLevel2(q, projectRubricForStudents);
  if (level2) base.modifiedLevel2 = level2;
  const recording =
    isFreeResponseType(q.type) && !isTeacherScored(q)
      ? normalizeRecordingConfig(q.recording)
      : undefined;
  if (recording) base.recording = recording;
  if (entries.length > 0) base.localized = localized;
  return base;
}
