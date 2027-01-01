import {
  categoriesOf,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import { imageOnlyPictures, type AnswerPicture } from './quizAnswerImages';
import { promptLabel } from '@/utils/quizPromptText';
import {
  isFreeResponseType,
  type QuizPassageRef,
  type QuizQuestion,
  type QuizResponse,
  type QuizSessionSection,
  type Rubric,
  type WrittenAnswerGrade,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import { explanationsForQuestion } from '@/utils/quizExplanations';
import type { RevealedExplanations } from '@/types';
import { gradableAnswers, isTeacherScored } from '@/utils/quizTeacherScored';
import {
  sectionSubtotals,
  type SectionSubtotal,
} from '@/utils/quizSectionSubtotals';
import { awardFor, isNotScoredFor } from '@/utils/quizSectionScoring';
import { formatQuizAnswerText } from '@/utils/assignmentExportShared';
import { isQuestionExcused, readSlotGrade } from '@/utils/mediaGrading';
import { paperChoiceOrder } from '@/utils/paperSheetPlan';
import {
  multiAnswerCorrectOptions,
  multiAnswerOptions,
  parseMultiAnswer,
} from '@/utils/quizMultiAnswer';
import { seededShuffle } from '@/utils/quizShuffle';
import { inEditorOrder, keepsOptionOrder } from '@/utils/quizChoiceRows';
import { orderServedQuestions } from '@/utils/questionBanks';
import { sanitizeQuizResponse } from '@/utils/security';
import {
  gradeQuestionForResponse,
  type QuestionGradeFn,
} from '@/utils/quizQuestionStats';
import type { StudentOutcome } from '@/utils/quizQuestionDrilldown';
import {
  formatRevealedAnswer,
  revealValueFor,
} from '@/utils/quizFibAlternates';
import {
  isPartGateClosed,
  modificationLevelForResponse,
  questionForResponse,
  type ModifiedSource,
} from '@/utils/quizCalcResponse';
import {
  modifiedPartsFor,
  modifiedTextFor,
} from '@/functions/src/shared/quizModificationLevels';
import { questionPartLabels } from '@/utils/quizPartGroups';
import {
  fillCalcPrompt,
  formatCalcAnswer,
} from '@/functions/src/shared/quizCalculated';

export interface StudentQuestionLine {
  questionId: string;
  number: number;
  text: string;
  type: QuizQuestion['type'];
  mark: StudentOutcome;
  pointsEarned: number;
  pointsMax: number;
  autoPointsEarned?: number;
  answerText: string;
  correctAnswerText: string | null;
  manual: boolean;
  explanation?: RevealedExplanations[string];
  options?: StudentOptionLine[];
  pairs?: StudentMatchPair[];
  categories?: string[];
  order?: { given: string[]; expected: string[] };
  answerHtml?: string;
  writtenGrade?: WrittenAnswerGrade;
  rubric?: Rubric;
  recorded?: 'audio' | 'video';
  stimulusIds?: string[];
  passageRef?: QuizPassageRef;
  partLabel?: string;
  partGateClosed?: boolean;
  teacherScored?: true;
  pictures?: ReadonlyMap<string, AnswerPicture>;
}

export interface StudentOptionLine {
  text: string;
  picked: boolean;
  correct: boolean;
}

export interface StudentMatchPair {
  term: string;
  given: string;
  expected: string;
  correct: boolean;
}

export function showsMissedKey(line: StudentQuestionLine): boolean {
  return (
    line.correctAnswerText !== null &&
    (line.mark === 'incorrect' || line.mark === 'partial')
  );
}

export interface StudentDrilldownOptions {
  choiceOrder?: Record<string, string[]>;
  recordedChoices?: Record<string, string[]>;
  includeExplanations?: boolean;
  rubricFor?: (question: QuizQuestion) => Rubric | undefined;
  showExtraAnswers?: boolean;
  drawOrder?: boolean;
  sections?: readonly QuizSessionSection[];
  modified?: ModifiedSource | null;
}

export interface StudentDrilldown {
  lines: StudentQuestionLine[];
  pointsEarned: number;
  pointsMax: number;
  award?: number;
  sections?: SectionSubtotal[];
  percent: number | null;
  provisional: boolean;
  submittedAt: number | null;
}

function isServed(response: QuizResponse, questionId: string): boolean {
  const served = response.servedQuestionIds;
  return !served || served.length === 0 || served.includes(questionId);
}

const same = (a: string, b: string) =>
  normalizeAnswer(a) === normalizeAnswer(b);

function mcOptions(
  q: QuizQuestion,
  answer: string,
  choiceOrder: string[] | undefined,
  recorded?: string[]
): StudentOptionLine[] {
  const order =
    choiceOrder && choiceOrder.length > 0
      ? choiceOrder
      : paperChoiceOrder({
          ...q,
          incorrectAnswers: q.incorrectAnswers.filter(Boolean),
        });
  return order.map((text, i) => ({
    text,
    picked:
      answer !== '' &&
      (same(text, answer) ||
        (recorded?.[i] !== undefined && same(recorded[i], answer))),
    correct: q.correctAnswer.trim() !== '' && same(text, q.correctAnswer),
  }));
}

function multiAnswerOptionLines(
  q: QuizQuestion,
  answer: string
): StudentOptionLine[] {
  const picked = new Set(parseMultiAnswer(answer).map(normalizeAnswer));
  const key = new Set(
    multiAnswerCorrectOptions(q.correctAnswer).map(normalizeAnswer)
  );
  const options = multiAnswerOptions(q);
  const ordered = keepsOptionOrder(q)
    ? inEditorOrder(q, options)
    : seededShuffle(options, `results-print:${q.id}`);
  return ordered.map((text) => ({
    text,
    picked: picked.has(normalizeAnswer(text)),
    correct: key.has(normalizeAnswer(text)),
  }));
}

const splitPair = (pair: string): [string, string] => {
  const sep = pair.indexOf(':');
  return sep < 0 ? [pair, ''] : [pair.slice(0, sep), pair.slice(sep + 1)];
};

function matchPairs(q: QuizQuestion, answer: string): StudentMatchPair[] {
  const given = new Map<string, string>();
  for (const p of answer ? answer.split('|') : []) {
    const [term, def] = splitPair(p);
    const key = normalizeAnswer(term);
    if (!given.has(key)) given.set(key, def);
  }
  const seen = new Set<string>();
  return q.correctAnswer
    .split('|')
    .filter(Boolean)
    .flatMap((p) => {
      const [term, expected] = splitPair(p);
      const key = normalizeAnswer(term);
      if (seen.has(key)) return [];
      seen.add(key);
      const answered = given.get(key) ?? '';
      return [
        {
          term,
          given: answered,
          expected,
          correct: answered !== '' && same(answered, expected),
        },
      ];
    });
}

function categorizePairs(q: QuizQuestion, answer: string): StudentMatchPair[] {
  const given = new Map<string, string>();
  for (const { card, category } of parseCategorizeAnswer(answer)) {
    const key = normalizeAnswer(card);
    if (category && !given.has(key)) given.set(key, category);
  }
  return parseCategorizeAnswer(q.correctAnswer).map((pair) => {
    const answered = given.get(normalizeAnswer(pair.card)) ?? '';
    return {
      term: pair.card,
      given: answered,
      expected: pair.category,
      correct: same(answered, pair.category),
    };
  });
}

function recordedKind(
  entry: Parameters<typeof formatQuizAnswerText>[1]
): 'audio' | 'video' | undefined {
  const art = entry.artifacts?.find(
    (a) => a.kind === 'audio' || a.kind === 'video'
  );
  return art ? (art.kind as 'audio' | 'video') : undefined;
}

export function computeStudentDrilldown(
  questions: QuizQuestion[],
  response: QuizResponse,
  gradeFn: QuestionGradeFn = gradeQuestionForResponse,
  options: StudentDrilldownOptions = {}
): StudentDrilldown {
  const answers = gradableAnswers(response, questions);
  const seen = new Set<string>();
  const lines: StudentQuestionLine[] = [];

  const drawn = response.servedQuestionIds;
  const ordered =
    options.drawOrder && drawn?.length
      ? orderServedQuestions(questions, drawn)
      : questions;
  const partLabels = questionPartLabels(
    ordered.filter((q) => isServed(response, q.id))
  );

  ordered.forEach((q) => {
    if (seen.has(q.id)) return;
    seen.add(q.id);
    if (!isServed(response, q.id)) return;
    const number = lines.length + 1;
    const entry = answers.get(q.id);
    const max = q.points ?? 1;
    const manual = isFreeResponseType(q.type);
    const hasKey = !manual && q.correctAnswer.trim() !== '';
    const answer = entry && !entry.unresponded ? (entry.answer ?? '') : '';
    const personal = q.calc
      ? questionForResponse(q, response, options.modified)
      : undefined;
    const own = personal?.calcValues;
    const typedNumbers = !!own && Object.keys(own).length === 0;
    const level = modificationLevelForResponse(response, options.modified);
    const seenText = modifiedTextFor(q, level);
    const prompt = promptLabel(seenText ? { ...q, text: seenText } : q);
    const base: Pick<
      StudentQuestionLine,
      | 'questionId'
      | 'number'
      | 'text'
      | 'type'
      | 'manual'
      | 'correctAnswerText'
      | 'explanation'
      | 'options'
      | 'pairs'
      | 'categories'
      | 'order'
      | 'answerHtml'
      | 'writtenGrade'
      | 'rubric'
      | 'recorded'
      | 'stimulusIds'
      | 'passageRef'
      | 'partLabel'
      | 'pictures'
      | 'teacherScored'
    > = {
      questionId: q.id,
      number,
      text:
        typedNumbers && personal?.modifiedText
          ? personal.modifiedText
          : q.calc && own
            ? fillCalcPrompt(prompt, q.calc, own)
            : prompt,
      type: q.type,
      manual,
      correctAnswerText: hasKey
        ? q.calc
          ? own && personal?.calc
            ? formatCalcAnswer(personal.calc, own)
            : null
          : q.type === 'FIB'
            ? formatRevealedAnswer(revealValueFor(q))
            : formatQuizAnswerText(q, { answer: q.correctAnswer })
        : null,
    };
    const levelStimuli =
      level > 0
        ? modifiedPartsFor(q, level === 2 ? 2 : 1).stimulusIds
        : undefined;
    const shownStimulusIds = levelStimuli?.length
      ? levelStimuli
      : q.stimulusIds;
    if (shownStimulusIds?.length) base.stimulusIds = [...shownStimulusIds];
    if (q.passageRef) base.passageRef = q.passageRef;
    const partLabel = partLabels.get(q.id);
    if (partLabel) base.partLabel = partLabel;
    if (isTeacherScored(q)) base.teacherScored = true;
    if (options.includeExplanations) {
      const explained = explanationsForQuestion(q);
      if (explained) base.explanation = explained;
    }
    const pictures = imageOnlyPictures(q);
    if (pictures.size > 0) base.pictures = pictures;
    if (q.type === 'MC') {
      base.options = mcOptions(
        q,
        answer,
        options.choiceOrder?.[q.id],
        options.recordedChoices?.[q.id]
      );
    } else if (q.type === 'MA') {
      base.options = multiAnswerOptionLines(q, answer);
    } else if (q.type === 'Matching') {
      base.pairs = matchPairs(q, answer);
    } else if (q.type === 'Categorize') {
      base.categories = categoriesOf(q).map((c) => c.trim());
      base.pairs = categorizePairs(q, answer);
    } else if (q.type === 'Ordering') {
      base.order = {
        given: answer ? answer.split('|') : [],
        expected: q.correctAnswer.split('|').filter(Boolean),
      };
    } else if (manual) {
      const grade = readSlotGrade(response.grading, q.id);
      const rubric = options.rubricFor
        ? options.rubricFor(q)
        : q.rubricSnapshot;
      if (grade) base.writtenGrade = grade;
      if (rubric) base.rubric = rubric;
      if (entry) {
        const recorded = recordedKind(entry);
        if (recorded) base.recorded = recorded;
      }
      const html =
        grade?.gradingSnapshot ?? (answer ? sanitizeQuizResponse(answer) : '');
      if (html) base.answerHtml = html;
    }

    if (isNotScoredFor(response, q.id)) {
      lines.push({
        ...base,
        correctAnswerText: null,
        explanation: undefined,
        options: base.options?.map((o) => ({ ...o, correct: false })),
        pairs: undefined,
        order: undefined,
        rubric: undefined,
        mark: 'notScored',
        pointsEarned: 0,
        pointsMax: 0,
        answerText:
          entry && !entry.unresponded ? formatQuizAnswerText(q, entry) : '',
      });
      return;
    }
    if (response[NOT_CHOSEN]?.includes(q.id)) {
      const written =
        options.showExtraAnswers &&
        entry &&
        (!entry.unresponded || entry.unresponded === 'passed')
          ? formatQuizAnswerText(q, { ...entry, unresponded: undefined })
          : '';
      lines.push({
        ...base,
        mark: 'notChosen',
        pointsEarned: 0,
        pointsMax: 0,
        answerText: written.trim() ? written : '',
      });
      return;
    }
    if (isQuestionExcused(q, response)) {
      lines.push({
        ...base,
        mark: 'excused',
        pointsEarned: 0,
        pointsMax: 0,
        answerText: entry ? formatQuizAnswerText(q, entry) : '',
      });
      return;
    }
    if (!entry || entry.unresponded) {
      lines.push({
        ...base,
        mark: 'noAnswer',
        pointsEarned: 0,
        pointsMax: max,
        answerText: '',
      });
      return;
    }

    const grade = gradeFn(q, entry.answer, response);
    let mark: StudentOutcome;
    if (grade.excused) mark = 'excused';
    else if (grade.state === 'not-attempted') mark = 'noAnswer';
    else if (grade.state === 'awaiting-grade') mark = 'ungraded';
    else if (grade.isCorrect) mark = 'correct';
    else if (grade.pointsEarned > 0) mark = 'partial';
    else mark = 'incorrect';

    lines.push({
      ...base,
      mark,
      pointsEarned: mark === 'excused' ? 0 : grade.pointsEarned,
      pointsMax: mark === 'excused' ? 0 : grade.pointsMax,
      ...(grade.autoPointsEarned !== undefined
        ? { autoPointsEarned: grade.autoPointsEarned }
        : {}),
      ...(mark === 'incorrect' &&
      isPartGateClosed(
        q,
        response,
        questions,
        options.modified?.overridesByStudentUid?.[response.studentUid]
          ?.questionIds
      )
        ? { partGateClosed: true }
        : {}),
      answerText: formatQuizAnswerText(q, entry),
    });
  });

  const sections = sectionSubtotals(
    options.sections,
    lines.map((l) => ({
      questionId: l.questionId,
      earned: l.pointsEarned,
      max: l.pointsMax,
      ungraded: l.mark === 'ungraded',
    })),
    response.status === 'completed'
  );
  const award = awardFor(response);
  let pointsEarned = award;
  let pointsMax = award;
  for (const line of lines) {
    pointsEarned += line.pointsEarned;
    pointsMax += line.pointsMax;
  }
  return {
    lines,
    pointsEarned,
    pointsMax,
    ...(award > 0 ? { award } : {}),
    ...(sections.length > 0 ? { sections } : {}),
    percent:
      pointsMax > 0 ? Math.round((pointsEarned / pointsMax) * 100) : null,
    provisional: lines.some((l) => l.mark === 'ungraded'),
    submittedAt: response.submittedAt ?? null,
  };
}
