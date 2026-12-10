import { imageOnlyPictures, type AnswerPicture } from './quizAnswerImages';
import { promptLabel } from '@/utils/quizPromptText';
import {
  isFreeResponseType,
  type QuizQuestion,
  type QuizResponse,
  type Rubric,
  type WrittenAnswerGrade,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import { explanationsForQuestion } from '@/utils/quizExplanations';
import type { RevealedExplanations } from '@/types';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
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
import { htmlToPlainText } from '@/utils/writtenAnnotations';
import {
  formatRevealedAnswer,
  revealValueFor,
} from '@/utils/quizFibAlternates';
import {
  modificationLevelForResponse,
  questionForResponse,
  type ModifiedSource,
} from '@/utils/quizCalcResponse';
import {
  modifiedPartsFor,
  modifiedTextFor,
} from '@/utils/quizModificationLevels';
import { fillCalcPrompt, formatCalcAnswer } from '@/utils/quizCalculated';

/** One question as one student saw it, graded live. */
export interface StudentQuestionLine {
  questionId: string;
  /** 1-based position in the quiz, matching the Questions screen. */
  number: number;
  text: string;
  type: QuizQuestion['type'];
  mark: StudentOutcome;
  pointsEarned: number;
  /** 0 when excused: the question leaves this student's denominator. */
  pointsMax: number;
  /** Set when a teacher override replaced the computed score (D6). */
  autoPointsEarned?: number;
  answerText: string;
  /** Answer key text on every auto-graded line with a key; null for written ones. */
  correctAnswerText: string | null;
  /** Written or recorded: graded by the teacher in the grader. */
  manual: boolean;
  /** The question's explanations, set only when the drilldown is built with them. */
  explanation?: RevealedExplanations[string];
  /** MC/MA: every option in the order it prints, with the student's picks and the key. */
  options?: StudentOptionLine[];
  /** Matching: one row per prompt the key lists. */
  pairs?: StudentMatchPair[];
  /** Ordering: the student's order and the key's order. */
  order?: { given: string[]; expected: string[] };
  /** Written: the formatted answer, sanitized; the grade snapshot when there is one. */
  answerHtml?: string;
  /** Written: the teacher's grade for the primary slot. */
  writtenGrade?: WrittenAnswerGrade;
  /** Written: the rubric this student was graded on. */
  rubric?: Rubric;
  /** The answer is a recording rather than text. */
  recorded?: 'audio' | 'video';
  stimulusIds?: string[];
  /** Picture-only answers by label, so a view can draw each one; absent when the question has none. */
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

/** The key under a line only when the student missed it: the screen's rule. */
export function showsMissedKey(line: StudentQuestionLine): boolean {
  return (
    line.correctAnswerText !== null &&
    (line.mark === 'incorrect' || line.mark === 'partial')
  );
}

export interface StudentDrilldownOptions {
  /** A paper batch's lettered option order per question; absent for online work. */
  choiceOrder?: Record<string, string[]>;
  /** The batch's wording when printed, which answers scanned before a reword still hold. */
  recordedChoices?: Record<string, string[]>;
  /** Carry each question's explanations on its line (teacher print). */
  includeExplanations?: boolean;
  /** The rubric after per-student overrides; defaults to the question's snapshot. */
  rubricFor?: (question: QuizQuestion) => Rubric | undefined;
  /** Keep the text of an extra answer that doesn't count. */
  showExtraAnswers?: boolean;
  /** Bank session: list served questions in the order they were drawn, as the student saw them. */
  drawOrder?: boolean;
  /** Assignment overrides, so a modified student's random-number answer is their typed-number one. */
  modified?: ModifiedSource | null;
}

export interface StudentDrilldown {
  lines: StudentQuestionLine[];
  pointsEarned: number;
  pointsMax: number;
  /** Rounded percent over the questions that count; null when none do. */
  percent: number | null;
  /** At least one answer still needs a teacher grade. */
  provisional: boolean;
  submittedAt: number | null;
}

function isServed(response: QuizResponse, questionId: string): boolean {
  const served = response.servedQuestionIds;
  return !served || served.length === 0 || served.includes(questionId);
}

function readableAnswer(
  question: QuizQuestion,
  entry: Parameters<typeof formatQuizAnswerText>[1]
): string {
  const text = formatQuizAnswerText(question, entry);
  return isFreeResponseType(question.type) && /<[a-z][\s\S]*>/i.test(text)
    ? htmlToPlainText(text).trim()
    : text;
}

const same = (a: string, b: string) =>
  normalizeAnswer(a) === normalizeAnswer(b);

/** Online options print in one fixed shuffle: authoring order would always put the key first. */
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

/** MA options in one fixed shuffle, each marked picked and/or in the key. */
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

function recordedKind(
  entry: Parameters<typeof formatQuizAnswerText>[1]
): 'audio' | 'video' | undefined {
  const art = entry.artifacts?.find(
    (a) => a.kind === 'audio' || a.kind === 'video'
  );
  return art ? (art.kind as 'audio' | 'video') : undefined;
}

/** Question-by-question results for one student; bank quizzes list only the questions served. */
export function computeStudentDrilldown(
  questions: QuizQuestion[],
  response: QuizResponse,
  gradeFn: QuestionGradeFn = gradeQuestionForResponse,
  options: StudentDrilldownOptions = {}
): StudentDrilldown {
  const answers = selectRepresentativeAnswers(response.answers ?? []);
  const seen = new Set<string>();
  const lines: StudentQuestionLine[] = [];

  const drawn = response.servedQuestionIds;
  // Numbered 1..n like the student's own results: draw order for bank sessions, quiz order otherwise.
  const ordered =
    options.drawOrder && drawn?.length
      ? orderServedQuestions(questions, drawn)
      : questions;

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
    // Random-number questions show this student's own numbers and answer.
    const personal = q.calc
      ? questionForResponse(q, response, options.modified)
      : undefined;
    const own = personal?.calcValues;
    const typedNumbers = !!own && Object.keys(own).length === 0;
    const level = modificationLevelForResponse(response, options.modified);
    // The wording this student saw: their level's, else the class's.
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
      | 'order'
      | 'answerHtml'
      | 'writtenGrade'
      | 'rubric'
      | 'recorded'
      | 'stimulusIds'
      | 'pictures'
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
    // A modified student saw their level's stimuli.
    const levelStimuli =
      level > 0
        ? modifiedPartsFor(q, level === 2 ? 2 : 1).stimulusIds
        : undefined;
    const shownStimulusIds = levelStimuli?.length
      ? levelStimuli
      : q.stimulusIds;
    if (shownStimulusIds?.length) base.stimulusIds = [...shownStimulusIds];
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

    if (response[NOT_CHOSEN]?.includes(q.id)) {
      // An answer that doesn't count stays readable; it shows as "Extra, not scored".
      const written =
        options.showExtraAnswers &&
        entry &&
        (!entry.unresponded || entry.unresponded === 'passed')
          ? readableAnswer(q, { ...entry, unresponded: undefined })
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
        answerText: entry ? readableAnswer(q, entry) : '',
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
      answerText: readableAnswer(q, entry),
    });
  });

  let pointsEarned = 0;
  let pointsMax = 0;
  for (const line of lines) {
    pointsEarned += line.pointsEarned;
    pointsMax += line.pointsMax;
  }
  return {
    lines,
    pointsEarned,
    pointsMax,
    percent:
      pointsMax > 0 ? Math.round((pointsEarned / pointsMax) * 100) : null,
    provisional: lines.some((l) => l.mark === 'ungraded'),
    submittedAt: response.submittedAt ?? null,
  };
}
