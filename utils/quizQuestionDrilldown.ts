import { parseCategorizeAnswer } from '@/functions/src/shared/quizCategorize';
import { displayFibAnswer } from '@/utils/quizFibBlanks';
import {
  isFreeResponseType,
  type QuizQuestion,
  type QuizResponse,
  type QuizResponseAnswer,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import {
  gradeAnswer,
  getResponseDocKey,
  normalizeAnswer,
  type ResponseDocKey,
} from '@/hooks/useQuizSession';
import { isPaperWrittenAnswer } from '@/utils/paperWritten';
import { gradableAnswers } from '@/utils/quizTeacherScored';
import { isNotScoredFor } from '@/utils/quizSectionScoring';
import {
  multiAnswerCorrectOptions,
  multiAnswerOptions,
  parseMultiAnswer,
} from '@/utils/quizMultiAnswer';
import { singleChoiceOptions } from '@/utils/quizChoiceRows';
import { isQuestionExcused } from '@/utils/mediaGrading';
import { placeOrderingAnswer } from '@/utils/quizOrderingPlacement';
import {
  gradeQuestionForResponse,
  type QuestionGradeFn,
} from '@/utils/quizQuestionStats';

export const COMMON_WRONG_ANSWER_SHARE = 0.4;
export const ORDERING_WRONG_ORDER_LIMIT = 3;

export interface AnswerGroup<T> {
  key: string;
  label: string;
  items: T[];
  isKey?: boolean;
}

function groupMultiAnswerPicks<T>(
  question: Pick<QuizQuestion, 'correctAnswer' | 'incorrectAnswers'>,
  entries: readonly { answer: string; item: T }[]
): AnswerGroup<T>[] {
  const keySet = new Set(
    multiAnswerCorrectOptions(question.correctAnswer).map(normalizeAnswer)
  );
  const groups = new Map<string, AnswerGroup<T>>();
  for (const label of multiAnswerOptions(question)) {
    const key = normalizeAnswer(label);
    if (!groups.has(key))
      groups.set(key, { key, label, items: [], isKey: keySet.has(key) });
  }
  for (const { answer, item } of entries) {
    const picked = new Set(parseMultiAnswer(answer).map(normalizeAnswer));
    for (const key of picked) groups.get(key)?.items.push(item);
  }
  return [...groups.values()];
}

function answerGroupKey(type: QuizQuestion['type'], answer: string): string {
  if (type !== 'Categorize' && type !== 'Matching')
    return normalizeAnswer(answer);
  return parseCategorizeAnswer(answer)
    .filter((p) => type === 'Matching' || p.category !== '')
    .map((p) => `${normalizeAnswer(p.card)}:${normalizeAnswer(p.category)}`)
    .sort()
    .join('|');
}

export function groupAnswersByOption<T>(
  question: Pick<QuizQuestion, 'type' | 'correctAnswer' | 'incorrectAnswers'>,
  entries: readonly { answer: string; item: T }[]
): AnswerGroup<T>[] {
  if (question.type === 'MA') return groupMultiAnswerPicks(question, entries);
  const groups = new Map<string, AnswerGroup<T>>();
  const isMc = question.type === 'MC';
  if (isMc) {
    const options = singleChoiceOptions(question);
    for (const label of options) {
      const key = normalizeAnswer(label);
      if (!groups.has(key)) groups.set(key, { key, label, items: [] });
    }
  }
  for (const { answer, item } of entries) {
    const key = answerGroupKey(question.type, answer);
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    // An MC answer that matches no current option is dropped, as in the monitor.
    else if (!isMc)
      groups.set(key, { key, label: answer.trim(), items: [item] });
  }
  const rows = [...groups.values()];
  return isMc ? rows : rows.sort((a, b) => b.items.length - a.items.length);
}

export type StudentOutcome =
  | 'correct'
  | 'partial'
  | 'incorrect'
  | 'ungraded'
  | 'noAnswer'
  | 'excused'
  /** Left out of a choose-N section (QUIZ_EXAMVIEW_IMPORT.md E14). */
  | 'notChosen'
  | 'notScored';

export interface DrilldownStudent {
  responseKey: ResponseDocKey;
  name: string;
}

export interface DrilldownAnswerRow {
  key: string;
  label: string;
  isCorrect: boolean;
  students: DrilldownStudent[];
}

export interface DrilldownPairRow {
  key: string;
  prompt: string;
  answer: string;
  correctCount: number;
  missedBy: DrilldownStudent[];
}

export interface DrilldownOrderingItemRow {
  key: string;
  position: number;
  label: string;
  inOrderCount: number;
  outOfOrder: DrilldownStudent[];
  usualSpot: number | null;
}

export type QuestionDistribution =
  | { kind: 'options'; rows: DrilldownAnswerRow[] }
  | { kind: 'orders'; rows: DrilldownAnswerRow[] }
  | { kind: 'pairs'; rows: DrilldownPairRow[]; cards?: boolean }
  | { kind: 'none' };

export interface QuestionDrilldown {
  questionId: string;
  servedCount: number;
  outcomes: Record<StudentOutcome, DrilldownStudent[]>;
  distribution: QuestionDistribution;
  commonWrongAnswer: { label: string; count: number } | null;
  orderingItems?: DrilldownOrderingItemRow[];
  oftenOutOfOrder?: string[];
  notScored?: true;
  answeredBy?: DrilldownStudent[];
  unansweredBy?: DrilldownStudent[];
}

const byName = (a: DrilldownStudent, b: DrilldownStudent) =>
  a.name.localeCompare(b.name);

function emptyOutcomes(): Record<StudentOutcome, DrilldownStudent[]> {
  return {
    correct: [],
    partial: [],
    incorrect: [],
    ungraded: [],
    noAnswer: [],
    excused: [],
    notChosen: [],
    notScored: [],
  };
}

function isServed(response: QuizResponse, questionId: string): boolean {
  if (response.status === 'joined') return false;
  const served = response.servedQuestionIds;
  return !served || served.length === 0 || served.includes(questionId);
}

function splitPair(pair: string): [string, string] {
  const sep = pair.indexOf(':');
  return sep < 0 ? [pair, ''] : [pair.slice(0, sep), pair.slice(sep + 1)];
}

function givenPairMap(answer: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const pair of normalizeAnswer(answer).split('|')) {
    const [left, right] = splitPair(pair);
    if (!map.has(left)) map.set(left, normalizeAnswer(right));
  }
  return map;
}

interface AnsweredEntry {
  student: DrilldownStudent;
  answer: string;
  outcome: StudentOutcome;
}

const hasWork = (entry: QuizResponseAnswer | undefined): boolean =>
  !!entry &&
  !entry.unresponded &&
  (entry.answer.trim() !== '' ||
    (entry.artifacts?.length ?? 0) > 0 ||
    isPaperWrittenAnswer(entry));

function buildDistribution(
  question: QuizQuestion,
  answered: AnsweredEntry[]
): QuestionDistribution {
  if (isFreeResponseType(question.type)) return { kind: 'none' };

  if (question.type === 'Matching') {
    const seen = new Set<string>();
    const rows: DrilldownPairRow[] = [];
    const maps = answered.map((e) => givenPairMap(e.answer));
    for (const pair of question.correctAnswer.split('|')) {
      const [prompt, answer] = splitPair(pair);
      const left = normalizeAnswer(prompt);
      if (!prompt.trim() || seen.has(left)) continue;
      seen.add(left);
      const right = normalizeAnswer(answer);
      const missedBy: DrilldownStudent[] = [];
      let correctCount = 0;
      answered.forEach((e, i) => {
        if (maps[i].get(left) === right) correctCount++;
        else missedBy.push(e.student);
      });
      rows.push({
        key: left,
        prompt: prompt.trim(),
        answer: answer.trim(),
        correctCount,
        missedBy: missedBy.sort(byName),
      });
    }
    return { kind: 'pairs', rows };
  }

  if (question.type === 'Categorize') {
    const maps = answered.map(
      (e) =>
        new Map(
          parseCategorizeAnswer(normalizeAnswer(e.answer)).map((p) => [
            p.card,
            p.category,
          ])
        )
    );
    const rows = parseCategorizeAnswer(question.correctAnswer).map((pair) => {
      const card = normalizeAnswer(pair.card);
      const category = normalizeAnswer(pair.category);
      const missedBy: DrilldownStudent[] = [];
      let correctCount = 0;
      answered.forEach((e, i) => {
        if ((maps[i].get(card) ?? '') === category) correctCount++;
        else missedBy.push(e.student);
      });
      return {
        key: card,
        prompt: pair.card,
        answer: pair.category || 'Uncategorized',
        correctCount,
        missedBy: missedBy.sort(byName),
      };
    });
    return { kind: 'pairs', rows, cards: true };
  }

  if (question.type === 'Ordering') {
    const wrong = answered.filter((e) => e.outcome !== 'correct');
    const rows = groupAnswersByOption(
      question,
      wrong.map((e) => ({ answer: e.answer, item: e.student }))
    )
      .slice(0, ORDERING_WRONG_ORDER_LIMIT)
      .map((g) => ({
        key: g.key,
        label: g.label
          .split('|')
          .map((s) => s.trim())
          .join(' → '),
        isCorrect: false,
        students: g.items.sort(byName),
      }));
    return { kind: 'orders', rows };
  }

  const groups = groupAnswersByOption(
    question,
    answered.map((e) => ({ answer: e.answer, item: e }))
  );
  const rows = groups.map((g) => ({
    key: g.key,
    label: displayFibAnswer(g.label),
    isCorrect:
      question.type === 'MC'
        ? gradeAnswer(question, g.label).isCorrect
        : question.type === 'MA'
          ? g.isKey === true
          : g.items.some((e) => e.outcome === 'correct'),
    students: g.items.map((e) => e.student).sort(byName),
  }));
  return { kind: 'options', rows };
}

function tallyDistribution(
  question: QuizQuestion,
  answered: AnsweredEntry[]
): QuestionDistribution {
  if (question.type !== 'MC' && question.type !== 'MA') return { kind: 'none' };
  return {
    kind: 'options',
    rows: groupAnswersByOption(
      question,
      answered.map((e) => ({ answer: e.answer, item: e.student }))
    ).map((g) => ({
      key: g.key,
      label: g.label,
      isCorrect: false,
      students: g.items.sort(byName),
    })),
  };
}

function buildOrderingItems(
  question: QuizQuestion,
  answered: AnsweredEntry[]
): DrilldownOrderingItemRow[] {
  const correct = question.correctAnswer.split('|');
  const rows: DrilldownOrderingItemRow[] = correct.map((label, i) => ({
    key: `${i}`,
    position: i + 1,
    label: label.trim(),
    inOrderCount: 0,
    outOfOrder: [],
    usualSpot: null,
  }));
  const spotCounts = correct.map(() => new Map<number, number>());
  for (const e of answered) {
    const { placedAt, misplaced } = placeOrderingAnswer(
      correct,
      e.answer.split('|')
    );
    misplaced.forEach((out, i) => {
      if (!out) {
        rows[i].inOrderCount++;
        return;
      }
      rows[i].outOfOrder.push(e.student);
      const at = placedAt[i];
      if (at !== null) spotCounts[i].set(at, (spotCounts[i].get(at) ?? 0) + 1);
    });
  }
  rows.forEach((row, i) => {
    let top: [number, number] | null = null;
    for (const [at, n] of spotCounts[i])
      if (!top || n > top[1] || (n === top[1] && at < top[0])) top = [at, n];
    row.usualSpot =
      top && (top[1] > 1 || row.outOfOrder.length === 1) ? top[0] + 1 : null;
    row.outOfOrder.sort(byName);
  });
  return rows.filter((r) => r.label !== '');
}

function findCommonWrongAnswer(
  distribution: QuestionDistribution,
  servedCount: number
): QuestionDrilldown['commonWrongAnswer'] {
  if (distribution.kind !== 'options' && distribution.kind !== 'orders')
    return null;
  if (servedCount === 0) return null;
  let top: DrilldownAnswerRow | null = null;
  for (const row of distribution.rows) {
    if (row.isCorrect) continue;
    if (!top || row.students.length > top.students.length) top = row;
  }
  if (!top || top.students.length / servedCount < COMMON_WRONG_ANSWER_SHARE)
    return null;
  return { label: top.label, count: top.students.length };
}

export function computeQuestionDrilldowns(
  questions: QuizQuestion[],
  responses: QuizResponse[],
  resolveName: (response: QuizResponse) => string,
  gradeFn: QuestionGradeFn = gradeQuestionForResponse
): Map<string, QuestionDrilldown> {
  const representatives = responses.map((r) => ({
    response: r,
    student: {
      responseKey: getResponseDocKey(r),
      name: resolveName(r),
    },
    answers: gradableAnswers(r, questions),
  }));

  const result = new Map<string, QuestionDrilldown>();
  for (const q of questions) {
    if (result.has(q.id)) continue;
    const outcomes = emptyOutcomes();
    const answered: AnsweredEntry[] = [];
    const answeredBy: DrilldownStudent[] = [];
    const unansweredBy: DrilldownStudent[] = [];

    for (const { response, student, answers } of representatives) {
      if (!isServed(response, q.id)) continue;
      if (isNotScoredFor(response, q.id)) {
        outcomes.notScored.push(student);
        const given = answers.get(q.id);
        if (given && !given.unresponded && given.answer.trim())
          answered.push({
            student,
            answer: given.answer,
            outcome: 'notScored',
          });
        if (hasWork(given)) answeredBy.push(student);
        else if (response.status === 'completed') unansweredBy.push(student);
        continue;
      }
      if (response[NOT_CHOSEN]?.includes(q.id)) {
        outcomes.notChosen.push(student);
        continue;
      }
      const entry = answers.get(q.id);
      if (!entry && response.status !== 'completed') continue;
      if (isQuestionExcused(q, response)) {
        outcomes.excused.push(student);
        continue;
      }
      if (!entry || entry.unresponded) {
        outcomes.noAnswer.push(student);
        continue;
      }
      const grade = gradeFn(q, entry.answer, response);
      let outcome: StudentOutcome;
      if (grade.excused) outcome = 'excused';
      else if (grade.state === 'not-attempted') outcome = 'noAnswer';
      else if (grade.state === 'awaiting-grade') outcome = 'ungraded';
      else if (grade.isCorrect) outcome = 'correct';
      else if (grade.pointsEarned > 0) outcome = 'partial';
      else outcome = 'incorrect';
      outcomes[outcome].push(student);
      if (outcome !== 'excused' && outcome !== 'noAnswer') {
        answered.push({ student, answer: entry.answer, outcome });
      }
    }

    for (const list of Object.values(outcomes)) list.sort(byName);
    const servedCount = (Object.keys(outcomes) as StudentOutcome[]).reduce(
      (sum, k) =>
        k === 'excused' || k === 'notChosen' || k === 'notScored'
          ? sum
          : sum + outcomes[k].length,
      0
    );
    if (outcomes.notScored.length > 0) {
      result.set(q.id, {
        questionId: q.id,
        servedCount: outcomes.notScored.length,
        outcomes,
        distribution: tallyDistribution(q, answered),
        commonWrongAnswer: null,
        notScored: true,
        answeredBy: answeredBy.sort(byName),
        unansweredBy: unansweredBy.sort(byName),
      });
      continue;
    }
    const distribution = buildDistribution(q, answered);
    const drilldown: QuestionDrilldown = {
      questionId: q.id,
      servedCount,
      outcomes,
      distribution,
      commonWrongAnswer: findCommonWrongAnswer(distribution, servedCount),
    };
    if (q.type === 'Ordering') {
      const items = buildOrderingItems(q, answered);
      drilldown.orderingItems = items;
      drilldown.oftenOutOfOrder =
        servedCount === 0
          ? []
          : items
              .filter(
                (r) =>
                  r.outOfOrder.length / servedCount >= COMMON_WRONG_ANSWER_SHARE
              )
              .map((r) => r.label);
    }
    result.set(q.id, drilldown);
  }
  return result;
}
