import type { ServedModificationLevel } from '../shared/quizModificationLevels';
import { calcAttemptKey } from '../shared/quizCalculated';
import {
  parsePublicQuestion,
  parseSyncedQuestion,
  parseTargets,
  type GroupQuestion,
  type ManualGrade,
  type QuestionTargetSnapshot,
  type RawAnswer,
  capAnswer,
} from '../plcAssessmentMath';
import {
  currentShortAnswerGrading,
  parseCompletedResponse,
  parsePaperWrittenQuestionIds,
  parseManualGrades,
} from '../recomputePlcAssessments';
import type { FibExtras } from '../shared/quizFibMatch';
import type { ResponseMedia } from '../quizMediaSlots';
import { parseChooseSections } from '../quizSectionsChosen';
import { isCompletionOnly, type TargetEvidence } from '../shared/gradebookCore';
import { scoreResponseTotal } from '../quizResponseTotal';
import {
  classCloseAt,
  hasStudentWindows,
  studentCloseAt,
  studentDueAt,
} from '../shared/studentWindow';
import type {
  BuildState,
  GradeKind,
  IndexAttempt,
  IndexRow,
  RowScore,
  SessionMeta,
} from './types';
import { asRecord, nonEmptyStringsIn } from '../utils/guards';

export { currentShortAnswerGrading };

export const GRADE_INDEX_SCHEMA_VERSION = 1;

type Doc = Record<string, unknown>;

const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const round2 = (n: number): number => Math.round(n * 100) / 100;

export function toMillis(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length > 0) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  const r = asRecord(v);
  if (typeof r.toMillis === 'function') return (r.toMillis as () => number)();
  if (typeof r.seconds === 'number') return r.seconds * 1000;
  if (typeof r._seconds === 'number') return r._seconds * 1000;
  return null;
}

export const TURN_IN_SLACK_MS = 15_000;

export function trustedTurnInMs(
  response: Doc,
  field: 'submittedAt' | 'completedAt'
): number | null {
  const claimed = toMillis(response[field]);
  if (claimed === null) return null;
  const stamp = asRecord(response.turnIn);
  if (typeof stamp.at !== 'number') return claimed;
  if (toMillis(stamp.claimed) !== claimed) return Math.max(claimed, stamp.at);
  return Math.abs(stamp.at - claimed) <= TURN_IN_SLACK_MS ? claimed : stamp.at;
}

function numberMap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, raw] of Object.entries(asRecord(v))) {
    const ms = toMillis(raw);
    if (ms !== null) out[k] = ms;
  }
  return out;
}

const TITLE_FIELDS: Record<GradeKind, string[]> = {
  quiz: ['quizTitle', 'title'],
  'video-activity': ['assignmentName', 'activityTitle', 'title'],
  'guided-learning': ['title'],
  flashcards: ['title'],
  projects: ['title'],
  'mini-app': ['assignmentName', 'appTitle', 'title'],
  'activity-wall': ['title', 'prompt'],
  writing: ['title'],
};

const STUDENT_TITLE_FIELDS: Partial<Record<GradeKind, string>> = {
  'video-activity': 'activityTitle',
  'mini-app': 'appTitle',
};

function openPeriodClose(
  period: Doc,
  sessionCloseAt: number | null
): number | null | undefined {
  if (period.state !== 'open' || sessionCloseAt === null) return undefined;
  const closeAt = toMillis(period.closeAt);
  if (closeAt !== null) return closeAt > sessionCloseAt ? closeAt : undefined;
  const openedAt = toMillis(period.openedAt);
  return openedAt !== null && openedAt > sessionCloseAt ? null : undefined;
}

export function parseSessionMeta(
  kind: GradeKind,
  sessionId: string,
  session: Doc,
  assignment: Doc = {}
): SessionMeta {
  const sessionCloseAt =
    typeof session.closeAt === 'number'
      ? classCloseAt(session)
      : toMillis(session.closeAt);
  const rosterIdByClassId: Record<string, string> = {};
  const openPeriodCloseAt: Record<string, number | null> = {};
  for (const [classId, p] of Object.entries(asRecord(session.periodAccess))) {
    const period = asRecord(p);
    const rosterId = asString(period.rosterId);
    if (rosterId) rosterIdByClassId[classId] = rosterId;
    const reopenedClose = openPeriodClose(period, sessionCloseAt);
    if (reopenedClose !== undefined) openPeriodCloseAt[classId] = reopenedClose;
  }
  const classIds = [
    ...new Set([
      ...nonEmptyStringsIn(session.classIds),
      ...nonEmptyStringsIn([session.classId]),
    ]),
  ];
  const title =
    TITLE_FIELDS[kind].map((f) => asString(session[f])).find((t) => t) ?? '';
  const studentTitle = asString(session[STUDENT_TITLE_FIELDS[kind] ?? '']);
  return {
    kind,
    sessionId,
    assignmentId:
      kind === 'mini-app'
        ? asString(session.assignmentId) || sessionId
        : sessionId,
    ownerUid: asString(session.teacherUid),
    title,
    ...(studentTitle && studentTitle !== title ? { studentTitle } : {}),
    rosterIds: nonEmptyStringsIn(session.rosterIds),
    classIds,
    openAt: toMillis(session.openAt),
    dueAt: toMillis(session.dueAt),
    closeAt: sessionCloseAt,
    createdAt: toMillis(session.createdAt) ?? toMillis(session.startedAt),
    individualTargeting: session.individualTargeting === true,
    ...(hasStudentWindows(session) ? { studentWindows: true } : {}),
    ...(session.mode === 'view-only' || session.assignmentMode === 'view-only'
      ? { viewOnly: true }
      : {}),
    passUntilByUid: numberMap(session.studentAccess),
    ...(session.ownTimesTaken
      ? {
          ownTimes: {
            ownTimesTaken: session.ownTimesTaken,
            studentOwnTimes: session.studentOwnTimes,
          },
        }
      : {}),
    openPeriodCloseAt,
    rosterIdByClassId,
    dueAtByRosterId: numberMap(assignment.dueAtByRosterId),
    dueAtByClassId: numberMap(session.dueAtByClassId),
  };
}

export function effectiveDueAt(
  meta: SessionMeta,
  classId: string | null,
  pointerDueAt: number | null
): number | null {
  const rosterId = classId ? meta.rosterIdByClassId[classId] : undefined;
  const rosterDue =
    classId && rosterId !== undefined
      ? meta.dueAtByRosterId[rosterId]
      : undefined;
  const dueAtByClassId =
    classId && rosterDue !== undefined
      ? { [classId]: rosterDue, ...meta.dueAtByClassId }
      : meta.dueAtByClassId;
  return studentDueAt(
    { dueAt: meta.dueAt, dueAtByClassId },
    classId,
    pointerDueAt
  );
}

export function classCloseFor(
  meta: SessionMeta,
  classId: string | null
): number | null {
  const open = classId !== null ? meta.openPeriodCloseAt?.[classId] : undefined;
  return open === undefined ? meta.closeAt : open;
}

export function extendedToFor(
  meta: SessionMeta,
  studentUid: string,
  pointerExtendedTo: number | null
): number | undefined {
  const until = Math.max(
    pointerExtendedTo ?? 0,
    meta.passUntilByUid?.[studentUid] ?? 0
  );
  return until > 0 ? until : undefined;
}

function onePerTurnIn(list: readonly IndexAttempt[]): IndexAttempt[] {
  const top = new Map<number, number>();
  for (const a of list)
    if (a.at > 0) top.set(a.at, Math.max(top.get(a.at) ?? a.n, a.n));
  return list.filter((a) => a.at <= 0 || top.get(a.at) === a.n);
}

export function mergeAttempts(
  previous: readonly IndexAttempt[],
  score: RowScore
): IndexAttempt[] {
  const n = score.attemptNumber ?? 1;
  if (score.state !== 'scored' && score.state !== 'awaiting-grade') {
    return onePerTurnIn(previous.filter((a) => a.n < n));
  }
  const current: IndexAttempt = {
    n,
    at: score.submittedAt ?? 0,
    points: score.points,
    max: score.max,
    state: score.state,
  };
  const others = previous.filter(
    (a) => a.n !== n && !(current.at > 0 && a.at === current.at)
  );
  return [...onePerTurnIn(others), current].sort((a, b) => a.n - b.n);
}

export interface AssembleInput {
  meta: SessionMeta;
  studentUid: string;
  score: RowScore;
  previousAttempts: readonly IndexAttempt[];
  previousEvidence?: TargetEvidence[];
  assigned: boolean;
  pointerDueAt: number | null;
  pointerCloseAt?: number | null;
  pointerExtendedTo?: number | null;
  now: number;
  previousCreatedAt?: number | null;
}

export function assembleRow(input: AssembleInput): IndexRow {
  const { meta } = input;
  let score = input.score;
  const classId =
    score.classId && meta.classIds.includes(score.classId)
      ? score.classId
      : meta.classIds.length === 1
        ? meta.classIds[0]
        : null;
  const dueAt = effectiveDueAt(meta, classId, input.pointerDueAt);
  const extendedTo = extendedToFor(
    meta,
    input.studentUid,
    input.pointerExtendedTo ?? null
  );
  const attempts = isCompletionOnly(meta.kind)
    ? []
    : mergeAttempts(input.previousAttempts, score);
  const last = attempts[attempts.length - 1];
  const unsubmitted =
    score.state === 'in-progress' || score.state === 'not-attempted';
  if (unsubmitted && last) {
    const evidenceAttempt = Math.max(...input.previousAttempts.map((a) => a.n));
    score = {
      ...score,
      targetEvidence:
        evidenceAttempt === last.n
          ? (input.previousEvidence ?? score.targetEvidence)
          : [],
      state: last.state,
      points: last.points,
      max: last.max ?? score.max,
      rawPct:
        last.points !== null && last.max
          ? round2((last.points / last.max) * 100)
          : null,
      submittedAt: last.at || null,
    };
  }
  return {
    kind: meta.kind,
    sessionId: meta.sessionId,
    assignmentId: meta.assignmentId,
    studentUid: input.studentUid,
    ownerUid: meta.ownerUid,
    editorUids: [],
    rosterIds: meta.rosterIds,
    classIds: meta.classIds,
    classId,
    rosterId:
      (classId ? meta.rosterIdByClassId[classId] : undefined) ??
      (meta.rosterIds.length === 1 ? meta.rosterIds[0] : null),
    title: meta.title,
    ...(meta.studentTitle ? { studentTitle: meta.studentTitle } : {}),
    rawPct: score.rawPct,
    points: score.points,
    max: score.max,
    state: score.state === 'in-progress' ? 'not-attempted' : score.state,
    submittedAt: score.submittedAt,
    dueAt,
    openAt: meta.openAt,
    closeAt: studentCloseAt(
      { closeAt: classCloseFor(meta, classId) },
      input.pointerCloseAt ?? null
    ),
    createdAt:
      meta.createdAt ?? meta.openAt ?? input.previousCreatedAt ?? input.now,
    attempts,
    targetEvidence: score.targetEvidence,
    published: score.published,
    assigned: input.assigned,
    ...(score.gradedBy ? { gradedBy: score.gradedBy } : {}),
    ...(score.excused ? { excused: true as const } : {}),
    ...(score.onPaper ? { onPaper: true as const } : {}),
    ...(extendedTo !== undefined ? { extendedTo } : {}),
    schemaVersion: GRADE_INDEX_SCHEMA_VERSION,
    updatedAt: input.now,
  };
}

function addEvidence(
  acc: Map<string, TargetEvidence>,
  targets: readonly QuestionTargetSnapshot[],
  earned: number,
  possible: number
): void {
  for (const t of targets) {
    const row = acc.get(t.id) ?? {
      targetId: t.id,
      kind: t.kind,
      ...(t.code ? { code: t.code } : {}),
      ...(t.label ? { label: t.label } : {}),
      ...(t.standardIds?.length ? { standardIds: t.standardIds } : {}),
      ...(t.parentId ? { parentId: t.parentId } : {}),
      earned: 0,
      possible: 0,
    };
    row.earned = round2(row.earned + earned);
    row.possible = round2(row.possible + possible);
    acc.set(t.id, row);
  }
}

export interface QuestionScoreInput {
  questions: GroupQuestion[];
  answers: RawAnswer[];
  servedQuestionIds?: string[];
  manualGrades?: Record<string, ManualGrade>;
  media?: ResponseMedia;
  fibAnswersByQuestion?: Record<string, FibExtras>;
  sectionsRaw?: unknown;
  countedChoices?: Record<string, string[]>;
  paperAttested?: boolean;
  paperWrittenQuestionIds?: readonly string[];
  responseKey?: string;
  modificationLevel?: ServedModificationLevel;
  extraPickScoring?: boolean;
  submitted?: boolean;
}

export interface QuestionScore {
  earned: number;
  max: number;
  awaiting: boolean;
  awaitingRecordingsOnly: boolean;
  noKey: boolean;
  notScored: boolean;
  excused: boolean;
  evidence: TargetEvidence[];
}

export function scoreQuestions(input: QuestionScoreInput): QuestionScore {
  const total = scoreResponseTotal({
    questions: input.questions,
    answers: input.answers,
    servedQuestionIds: input.servedQuestionIds,
    sections: parseChooseSections(input.sectionsRaw),
    countedChoices: input.countedChoices,
    manualGrades: input.manualGrades,
    media: input.media,
    fibAnswersFor: (id) => input.fibAnswersByQuestion?.[id],
    paperAttested: input.paperAttested,
    extraPickScoring: input.extraPickScoring,
    paperWrittenQuestionIds: input.paperWrittenQuestionIds,
    calcKey: input.responseKey,
    modificationLevel: input.modificationLevel ?? 0,
    submitted: input.submitted,
  });
  const evidence = new Map<string, TargetEvidence>();
  for (const t of total.questions) {
    if (
      !t.counted ||
      t.grade.excused ||
      t.state === 'awaiting-grade' ||
      t.state === 'no-key'
    )
      continue;
    addEvidence(
      evidence,
      t.question.targets,
      t.grade.pointsEarned,
      t.question.points
    );
  }
  return {
    earned: round2(total.earned),
    max: round2(total.max),
    awaiting: total.awaiting,
    awaitingRecordingsOnly:
      total.awaiting &&
      total.questions.every(
        (t) =>
          !t.counted ||
          t.state !== 'awaiting-grade' ||
          t.grade.awaitsRecording === true
      ),
    noKey: total.noKey,
    notScored: total.notScored,
    excused: total.excused,
    evidence: [...evidence.values()].sort((a, b) =>
      a.targetId < b.targetId ? -1 : a.targetId > b.targetId ? 1 : 0
    ),
  };
}

export function keyQuestions(
  keyRaw: unknown,
  snapshotRaw: unknown = [],
  publicRaw: unknown = []
): GroupQuestion[] {
  const publicQuestions = (Array.isArray(publicRaw) ? publicRaw : [])
    .map(parsePublicQuestion)
    .filter((q): q is GroupQuestion => q !== null);
  const recorded = new Set(
    publicQuestions.filter((q) => q.recording).map((q) => q.id)
  );
  const snapshotTargets = new Map<string, GroupQuestion['targets']>();
  for (const entry of Array.isArray(snapshotRaw) ? snapshotRaw : []) {
    const parsed = parsePublicQuestion(entry);
    if (parsed && parsed.targets.length > 0)
      snapshotTargets.set(parsed.id, parsed.targets);
  }
  const fromKey = (Array.isArray(keyRaw) ? keyRaw : [])
    .map(parseSyncedQuestion)
    .filter((q): q is GroupQuestion => q !== null);
  const base = fromKey.length > 0 ? fromKey : publicQuestions;
  const seen = new Set<string>();
  return base
    .filter((q) => (seen.has(q.id) ? false : (seen.add(q.id), true)))
    .map((q) => (recorded.has(q.id) ? { ...q, recording: true } : q))
    .map((q) =>
      q.targets.length === 0 && snapshotTargets.has(q.id)
        ? { ...q, targets: snapshotTargets.get(q.id) ?? [] }
        : q
    );
}

function exactStored(
  stored: number,
  q: QuestionScore
): { rawPct: number; points: number } | null {
  if (q.awaiting || q.noKey || q.max <= 0) return null;
  const pct = (q.earned / q.max) * 100;
  if (Math.round(pct) !== Math.round(stored)) return null;
  return { rawPct: round2(pct), points: q.earned };
}

const POINT_STEPS = [1, 2, 4, 3];
const ROUNDED_PCT_SLACK = 0.5;

function pointsFromRoundedPct(pct: number, max: number): number {
  const points = (pct / 100) * max;
  const slack = (ROUNDED_PCT_SLACK / 100) * max;
  for (const step of POINT_STEPS) {
    const near = Math.round(points * step) / step;
    if (Math.abs(near - points) <= slack) return round2(near);
  }
  return round2(points);
}

function pctOf(earned: number, max: number): number | null {
  return max > 0 ? Math.round((earned / max) * 100) : null;
}

export function isReviewQuiz(session: Doc, assignment: Doc = {}): boolean {
  const pick = (f: string) => asString(session[f]) || asString(assignment[f]);
  const widgetKind = pick('widgetKind');
  if (widgetKind === 'quiz' || widgetKind === 'review') {
    return widgetKind === 'review';
  }
  if (pick('mode') === 'view-only') return false;
  return ['teacher', 'auto', 'game'].includes(pick('sessionMode'));
}

export function isPublished(session: Doc, perStudent: Doc): boolean {
  const mode = asString(asRecord(perStudent.resultsOverride).mode);
  if (mode === 'shown') return true;
  if (mode === 'hidden') return false;
  return toMillis(session.scorePublishedAt) !== null;
}

export interface QuizContext {
  questions: GroupQuestion[];
  fibAnswersByStudent: (studentUid: string) => Record<string, FibExtras>;
  overrideQuestionIds: (studentUid: string) => string[];
  modificationLevel?: (
    studentUid: string,
    response?: Doc
  ) => ServedModificationLevel;
  paperCopyBatchIds?: ReadonlySet<string>;
}

export function quizQuestionScore(
  session: Doc,
  response: Doc,
  ctx: QuizContext,
  responseKey?: string
): QuestionScore {
  const parsed = parseCompletedResponse(response);
  const studentUid = parsed.studentUid;
  return scoreQuestions({
    questions: ctx.questions,
    answers: parsed.answers,
    servedQuestionIds: parsed.servedQuestionIds?.length
      ? parsed.servedQuestionIds
      : ctx.overrideQuestionIds(studentUid),
    manualGrades: parsed.manualGrades,
    media: parsed.media,
    fibAnswersByQuestion: ctx.fibAnswersByStudent(studentUid),
    modificationLevel: ctx.modificationLevel?.(studentUid, response) ?? 0,
    sectionsRaw: session.sections,
    submitted: asString(response.status) === 'completed',
    countedChoices: parsed.countedChoices,
    extraPickScoring: session.extraPickScoring === true,
    paperWrittenQuestionIds: parsePaperWrittenQuestionIds(
      session.paperWrittenQuestionIds
    ),
    paperAttested:
      asString(response.paperBatchId) !== '' ||
      asString(response.paperWrittenBatchId) !== '',
    responseKey: responseKey
      ? calcAttemptKey(responseKey, response)
      : undefined,
  });
}

export function scoreQuizResponse(
  session: Doc,
  response: Doc,
  ctx: QuizContext,
  responseKey?: string
): RowScore {
  const status = asString(response.status);
  const parsed = parseCompletedResponse(response);
  const completed = status === 'completed';
  const attemptsDone =
    typeof response.completedAttempts === 'number'
      ? response.completedAttempts
      : completed
        ? 1
        : 0;
  const q = quizQuestionScore(session, response, ctx, responseKey);
  const paperBatchId = asString(response.paperBatchId);
  const base = {
    classId: parsed.classId ?? null,
    published: isPublished(session, response),
    ...(paperBatchId && ctx.paperCopyBatchIds?.has(paperBatchId)
      ? { onPaper: true as const }
      : {}),
    targetEvidence: completed ? q.evidence : [],
  };
  if (!completed) {
    return {
      ...base,
      rawPct: null,
      points: null,
      max: q.max || null,
      state: status === 'in-progress' ? 'in-progress' : 'not-attempted',
      submittedAt: null,
      attemptNumber: attemptsDone + 1,
    };
  }
  const submittedAt = trustedTurnInMs(response, 'submittedAt');
  if (q.notScored || q.excused) {
    return {
      ...base,
      ...(q.excused ? { excused: true as const } : {}),
      rawPct: null,
      points: null,
      max: null,
      state: 'scored',
      submittedAt,
      attemptNumber: Math.max(attemptsDone, 1),
    };
  }
  const stored = parsed.score;
  const exact = stored !== null ? exactStored(stored, q) : null;
  let state: BuildState = 'scored';
  let rawPct: number | null;
  if (exact) rawPct = exact.rawPct;
  else if (stored !== null) rawPct = stored;
  else if (q.awaiting) {
    state = 'awaiting-grade';
    rawPct = null;
  } else rawPct = q.noKey ? null : pctOf(q.earned, q.max);
  if (state === 'scored' && rawPct === null) state = 'awaiting-grade';
  const max = q.max > 0 ? q.max : null;
  return {
    ...base,
    rawPct,
    points:
      rawPct !== null && max !== null
        ? stored !== null && !exact
          ? pointsFromRoundedPct(stored, max)
          : q.earned
        : null,
    max,
    state,
    submittedAt,
    attemptNumber: Math.max(attemptsDone, 1),
  };
}

export function firstVaEntries<T extends Record<string, unknown>>(
  answers: T[]
): T[] {
  const seen = new Set<unknown>();
  return answers.filter(
    (a) => !seen.has(a.questionId) && !!seen.add(a.questionId)
  );
}

export function scoreVideoResponse(
  session: Doc,
  response: Doc,
  questions: GroupQuestion[]
): RowScore {
  const checked =
    session.sessionMode === 'teacher' &&
    typeof response.checkedAnswers === 'object' &&
    response.checkedAnswers !== null
      ? asRecord(response.checkedAnswers)
      : null;
  const answers: RawAnswer[] = firstVaEntries(
    (Array.isArray(response.answers) ? response.answers : [])
      .map(asRecord)
      .filter((a) => asString(a.questionId))
  )
    // A live run scores only what the check callable recorded.
    .filter(
      (a) =>
        !checked ||
        asRecord(checked[asString(a.questionId)]).answer === a.answer
    )
    .map((a) => ({
      questionId: asString(a.questionId),
      answer: capAnswer(asString(a.answer)),
      answeredAt: toMillis(a.answeredAt) ?? undefined,
    }));
  const completedAt = toMillis(response.completedAt);
  const attemptsDone =
    typeof response.completedAttempts === 'number'
      ? response.completedAttempts
      : completedAt !== null
        ? 1
        : 0;
  const live = asRecord(session.live);
  const q = scoreQuestions({
    questions: questions.map((x) =>
      x.type === 'SA' ? { ...x, type: 'free-response' } : x
    ),
    answers,
    servedQuestionIds:
      Object.keys(live).length > 0
        ? nonEmptyStringsIn(live.askedQuestionIds)
        : undefined,
    manualGrades: parseManualGrades(
      currentShortAnswerGrading(response.grading, response.answers)
    ),
  });
  const stored =
    typeof response.score === 'number' && Number.isFinite(response.score)
      ? response.score
      : null;
  const classId = asString(response.classId) || null;
  const published = isPublished(session, response);
  if (completedAt === null) {
    return {
      classId,
      published,
      targetEvidence: [],
      rawPct: null,
      points: null,
      max: q.max || null,
      state: answers.length > 0 ? 'in-progress' : 'not-attempted',
      submittedAt: null,
      attemptNumber: attemptsDone + 1,
    };
  }
  const max = q.max > 0 ? q.max : null;
  const exact = stored !== null ? exactStored(stored, q) : null;
  const rawPct =
    exact?.rawPct ?? stored ?? (q.awaiting ? null : pctOf(q.earned, q.max));
  return {
    classId,
    published,
    targetEvidence: q.evidence,
    rawPct,
    points: exact
      ? exact.points
      : rawPct !== null && max !== null
        ? pointsFromRoundedPct(rawPct, max)
        : null,
    max,
    state: rawPct === null ? 'awaiting-grade' : 'scored',
    submittedAt: trustedTurnInMs(response, 'completedAt'),
    attemptNumber: Math.max(attemptsDone, 1),
  };
}

export function parseStepTargets(
  raw: unknown
): Map<string, QuestionTargetSnapshot[]> {
  const out = new Map<string, QuestionTargetSnapshot[]>();
  for (const [stepId, tags] of Object.entries(asRecord(raw))) {
    const parsed = parseTargets(tags);
    if (parsed.length > 0) out.set(stepId, parsed);
  }
  return out;
}

export function guidedLearningEvidence(
  gradable: Set<string>,
  answers: Doc[],
  stepTargets: Map<string, QuestionTargetSnapshot[]>
): TargetEvidence[] {
  const acc = new Map<string, TargetEvidence>();
  const byStep = new Map<string, Doc>();
  for (const a of answers) {
    const id = asString(a.stepId);
    if (id && !byStep.has(id)) byStep.set(id, a);
  }
  for (const [stepId, targets] of stepTargets) {
    if (gradable.size > 0 && !gradable.has(stepId)) continue;
    const answer = byStep.get(stepId);
    if (answer && typeof answer.isCorrect !== 'boolean') continue;
    addEvidence(acc, targets, answer?.isCorrect === true ? 1 : 0, 1);
  }
  return [...acc.values()].sort((a, b) =>
    a.targetId < b.targetId ? -1 : a.targetId > b.targetId ? 1 : 0
  );
}

export function scoreGuidedLearningResponse(
  session: Doc,
  response: Doc,
  stepTargets: Map<string, QuestionTargetSnapshot[]> = new Map()
): RowScore {
  const steps = Array.isArray(session.publicSteps) ? session.publicSteps : [];
  const gradable = new Set(
    steps
      .map(asRecord)
      .filter((s) => s.question && asString(s.id))
      .map((s) => asString(s.id))
  );
  const answers = (Array.isArray(response.answers) ? response.answers : []).map(
    asRecord
  );
  const max = gradable.size > 0 ? gradable.size : null;
  const completedAt = toMillis(response.completedAt);
  const stored =
    typeof response.score === 'number' && Number.isFinite(response.score)
      ? response.score
      : null;
  const classId = asString(response.classId) || null;
  const published = isPublished(session, response);
  if (completedAt === null) {
    return {
      classId,
      published,
      targetEvidence: [],
      rawPct: null,
      points: null,
      max,
      state: answers.length > 0 ? 'in-progress' : 'not-attempted',
      submittedAt: null,
      attemptNumber: null,
    };
  }
  const rawPct = stored;
  return {
    classId,
    published,
    targetEvidence:
      stored !== null
        ? guidedLearningEvidence(gradable, answers, stepTargets)
        : [],
    rawPct,
    points:
      rawPct !== null && max !== null
        ? pointsFromRoundedPct(rawPct, max)
        : null,
    max,
    state: rawPct === null ? 'awaiting-grade' : 'scored',
    submittedAt: trustedTurnInMs(response, 'completedAt') ?? completedAt,
    attemptNumber: null,
  };
}

const releasesOnSubmit = (session: Doc): boolean => {
  const visibility = asString(session.scoreVisibility);
  return visibility !== '' && visibility !== 'none';
};

export function scoreFlashcardProgress(session: Doc, progress: Doc): RowScore {
  const submittedAt = toMillis(progress.submittedAt);
  const total = typeof progress.total === 'number' ? progress.total : null;
  const correct = typeof progress.score === 'number' ? progress.score : null;
  const scored = submittedAt !== null && total !== null && correct !== null;
  const attemptsDone =
    typeof progress.completedAttempts === 'number'
      ? progress.completedAttempts
      : scored
        ? 1
        : 0;
  return {
    classId: asString(progress.classId) || null,
    published: isPublished(
      {
        scorePublishedAt:
          session.scorePublishedAt ??
          (releasesOnSubmit(session) ? submittedAt : null),
      },
      progress
    ),
    targetEvidence: [],
    rawPct: scored && total > 0 ? pctOf(correct, total) : null,
    points: scored ? correct : null,
    max: total,
    state: scored
      ? 'scored'
      : progress.lastActiveAt
        ? 'in-progress'
        : 'not-attempted',
    submittedAt,
    attemptNumber: scored ? Math.max(attemptsDone, 1) : attemptsDone + 1,
  };
}

export function scoreProjectMember(
  grade: Doc,
  group: Doc,
  memberUid: string
): RowScore {
  const max = typeof grade.maxPoints === 'number' ? grade.maxPoints : null;
  const override = asRecord(asRecord(grade.overridesByUid)[memberUid]);
  const points =
    typeof override.points === 'number'
      ? override.points
      : typeof grade.points === 'number'
        ? grade.points
        : null;
  const scored = points !== null && max !== null;
  return {
    classId: asString(group.classId) || null,
    published: grade.released === true,
    targetEvidence: [],
    rawPct: scored && max > 0 ? round2((points / max) * 100) : null,
    points,
    max,
    state: scored ? 'scored' : 'awaiting-grade',
    submittedAt: toMillis(grade.gradedAt),
    attemptNumber: null,
  };
}

export function scoreWritingResponse(
  maxPoints: number | null,
  response: Doc
): RowScore {
  const grade = asRecord(response.grade);
  const status = asString(response.status);
  const submittedAt = toMillis(response.turnedInAt);
  const points =
    typeof grade.pointsAwarded === 'number' ? grade.pointsAwarded : null;
  const max =
    typeof grade.maxPoints === 'number' && grade.maxPoints > 0
      ? grade.maxPoints
      : maxPoints;
  const excused = grade.excused === true;
  const scored = excused || (points !== null && max !== null);
  return {
    classId: asString(response.classId) || null,
    published: true,
    targetEvidence: [],
    rawPct:
      !excused && scored && max !== null && max > 0
        ? round2(((points as number) / max) * 100)
        : null,
    points: excused ? null : points,
    max,
    state: scored
      ? 'scored'
      : submittedAt !== null && status !== 'revising'
        ? 'awaiting-grade'
        : status
          ? 'in-progress'
          : 'not-attempted',
    submittedAt,
    attemptNumber: null,
    ...(excused ? { excused: true as const } : {}),
  };
}

export function scoreCompletion(
  submittedAt: number | null,
  classId: string | null
): RowScore {
  return {
    classId,
    published: true,
    targetEvidence: [],
    rawPct: null,
    points: null,
    max: null,
    state: submittedAt !== null ? 'scored' : 'not-attempted',
    submittedAt,
    attemptNumber: null,
  };
}

export function scoreMiniAppBest(
  session: Doc,
  submission: Doc,
  classId: string | null
): RowScore | null {
  const best = asRecord(submission.best);
  const { score, maxScore } = best;
  if (
    typeof score !== 'number' ||
    typeof maxScore !== 'number' ||
    !Number.isFinite(score) ||
    !Number.isFinite(maxScore) ||
    maxScore <= 0
  )
    return null;
  if (best.gradedBy === 'app')
    return {
      classId,
      published: session.showCorrectAnswers !== false,
      targetEvidence: [],
      rawPct: null,
      points: null,
      max: null,
      state: 'awaiting-grade',
      submittedAt: toMillis(submission.submittedAt),
      attemptNumber: null,
      gradedBy: 'app',
    };
  return {
    classId,
    published:
      session.showCorrectAnswers !== false ||
      (asString(session.scoreVisibility) !== 'none' &&
        toMillis(session.scorePublishedAt) !== null),
    targetEvidence: [],
    rawPct: round2((score / maxScore) * 100),
    points: score,
    max: maxScore,
    state: 'scored',
    submittedAt: toMillis(submission.submittedAt),
    attemptNumber: null,
    gradedBy: 'server',
  };
}

export const rowId = (
  kind: string,
  sessionId: string,
  studentUid: string
): string => `${kind}__${sessionId}__${studentUid}`;

export const legacyRowId = (sessionId: string, studentUid: string): string =>
  `${sessionId}__${studentUid}`;
