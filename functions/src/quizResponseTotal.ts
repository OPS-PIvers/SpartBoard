import {
  gradeGroupAnswer,
  paperAnswerOwed,
  selectRepresentativeAnswers,
  trustedPaperTranscript,
  type GroupQuestion,
  type LocalGrade,
  type LocalGradeState,
  type ManualGrade,
  type RawAnswer,
} from './plcAssessmentMath';
import { applyMediaSlots, type ResponseMedia } from './quizMediaSlots';
import type { FibExtras } from './shared/quizFibMatch';
import {
  notChosenIds,
  notScoredIds,
  sectionsAward,
  type ChooseSection,
} from './quizSectionsChosen';
import { withLevelCalcValues } from './shared/quizCalculated';
import type { ServedModificationLevel } from './shared/quizModificationLevels';

const GATE_TYPES = new Set(['MC', 'MA', 'Matching', 'Ordering', 'Categorize']);

export function closedPartGates(input: {
  questions: Iterable<GroupQuestion>;
  answers: readonly RawAnswer[];
  servedQuestionIds?: readonly string[] | null;
  notChosen?: ReadonlySet<string>;
  manualGrades?: Record<string, ManualGrade>;
}): Set<string> {
  const closed = new Set<string>();
  const questions = [...input.questions];
  const gated = questions.filter((q) => q.needsPartA === true && q.partGroup);
  if (gated.length === 0) return closed;
  const served = input.servedQuestionIds?.length
    ? new Set(input.servedQuestionIds)
    : null;
  const answers = selectRepresentativeAnswers([...input.answers]);
  for (const q of gated) {
    if (!GATE_TYPES.has(q.type) && q.type !== 'FIB') continue;
    const first = questions.find((x) => x.partGroup === q.partGroup);
    if (!first || first.id === q.id || !GATE_TYPES.has(first.type)) continue;
    if (served && !served.has(first.id)) continue;
    if (input.notChosen?.has(first.id)) continue;
    const manual = input.manualGrades?.[first.id];
    const grade = gradeGroupAnswer(
      first,
      answers.get(first.id)?.answer ?? '',
      manual?.override === true ? manual : undefined
    );
    if (grade.state !== 'no-key' && !grade.isCorrect) closed.add(q.id);
  }
  return closed;
}

export interface ResponseTotalInput {
  questions: readonly GroupQuestion[];
  answers: readonly RawAnswer[];
  servedQuestionIds?: readonly string[];
  sections?: readonly ChooseSection[];
  countedChoices?: Record<string, string[]>;
  manualGrades?: Record<string, ManualGrade>;
  media?: ResponseMedia;
  fibAnswersFor?: (questionId: string) => FibExtras | undefined;
  paperAttested?: boolean;
  paperWrittenQuestionIds?: readonly string[];
  calcKey?: string;
  modificationLevel?: ServedModificationLevel;
  prepare?: (question: GroupQuestion) => GroupQuestion;
  extraPickScoring?: boolean;
  submitted?: boolean;
}

export interface QuestionTotal {
  question: GroupQuestion;
  answer: RawAnswer | undefined;
  grade: LocalGrade;
  state: LocalGradeState;
  counted: boolean;
}

export interface ResponseTotal {
  earned: number;
  max: number;
  gradedMax: number;
  award: number;
  awaiting: boolean;
  noKey: boolean;
  notScored: boolean;
  excused: boolean;
  unknownServed: string[];
  questions: QuestionTotal[];
}

export function scoreResponseTotal(input: ResponseTotalInput): ResponseTotal {
  const byId = new Map<string, GroupQuestion>();
  for (const q of input.questions) if (!byId.has(q.id)) byId.set(q.id, q);
  const subset = input.servedQuestionIds?.length
    ? [...new Set(input.servedQuestionIds)]
    : null;
  const served = subset ?? [...byId.keys()];
  const notChosen = notChosenIds(
    input.sections ? [...input.sections] : undefined,
    input.answers,
    subset ?? undefined,
    input.countedChoices
  );
  const representative = selectRepresentativeAnswers([...input.answers]);
  const gates = closedPartGates({
    questions: byId.values(),
    answers: input.answers,
    servedQuestionIds: subset,
    notChosen,
    manualGrades: input.manualGrades,
  });
  const paperWritten = new Set(input.paperWrittenQuestionIds ?? []);
  const prepare =
    input.prepare ??
    ((q: GroupQuestion) =>
      withLevelCalcValues(q, input.calcKey, input.modificationLevel ?? 0));

  const submitted = input.submitted !== false;
  const award = submitted ? sectionsAward(input.sections) : 0;
  const out: ResponseTotal = {
    earned: award,
    max: award,
    gradedMax: award,
    award,
    awaiting: false,
    noKey: false,
    notScored: false,
    excused: false,
    unknownServed: [],
    questions: [],
  };
  let excused = false;
  const servedSet = new Set(served);
  for (const id of served)
    if (!byId.has(id) && !notChosen.has(id)) out.unknownServed.push(id);
  for (const [id, question] of byId) {
    if (!servedSet.has(id)) continue;
    const answer = representative.get(id);
    const own = prepare(question);
    const prepared = gates.has(id) ? { ...own, partGateClosed: true } : own;
    const base = gradeGroupAnswer(
      input.extraPickScoring && prepared.type === 'MA'
        ? { ...prepared, extraPickScoring: true }
        : prepared,
      answer?.answer ?? '',
      input.manualGrades?.[id],
      question.type === 'FIB' ? input.fibAnswersFor?.(id) : undefined,
      trustedPaperTranscript(question, input.paperAttested, answer)
    );
    const writtenOnPaper = paperWritten.has(id);
    const owedOnPaper =
      base.state === 'not-attempted' &&
      ((input.paperAttested === true &&
        (question.type === 'free-response' || writtenOnPaper) &&
        paperAnswerOwed(answer?.paperTranscript)) ||
        (writtenOnPaper && answer?.paperTranscript !== 'blank'));
    const grade = applyMediaSlots(
      question,
      input,
      owedOnPaper ? { ...base, state: 'awaiting-grade' } : base
    );
    let state = grade.state;
    if (state === 'awaiting-grade' && question.teacherScored && !submitted)
      state = 'not-attempted';
    const counted = !notChosen.has(id);
    out.questions.push({ question, answer, grade, state, counted });
    if (!counted) continue;
    if (grade.excused) {
      excused = true;
      continue;
    }
    out.max += question.points;
    if (state === 'awaiting-grade') {
      out.awaiting = true;
      continue;
    }
    if (state === 'no-key') {
      out.noKey = true;
      continue;
    }
    out.earned += grade.pointsEarned;
    out.gradedMax += grade.pointsMax;
  }
  out.excused = excused && out.max === 0 && out.unknownServed.length === 0;
  out.notScored =
    !out.excused &&
    out.max === 0 &&
    out.unknownServed.length === 0 &&
    [...notScoredIds(input.sections)].some((id) => servedSet.has(id));
  return out;
}
