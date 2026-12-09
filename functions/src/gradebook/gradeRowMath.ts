// Pure builders for grade index rows, one per activity kind (docs/plans/shipped/GRADEBOOK.md D10, D11, D15, D25).
import type { ServedModificationLevel } from '../quizModificationLevels.gen';
import { calcAttemptKey } from '../quizCalculated';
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
import type { FibExtras } from '../quizFibMatch';
import { parseChooseSections } from '../quizSectionsChosen';
import { isCompletionOnly, type TargetEvidence } from '../gradebookCore';
import { scoreResponseTotal } from '../quizResponseTotal';
import {
  classCloseAt,
  hasStudentWindows,
  studentCloseAt,
  studentDueAt,
} from '../studentWindow';
import type {
  BuildState,
  GradeKind,
  IndexAttempt,
  IndexRow,
  RowScore,
  SessionMeta,
} from './types';

export { currentShortAnswerGrading };

export const GRADE_INDEX_SCHEMA_VERSION = 1;

type Doc = Record<string, unknown>;

const asRecord = (v: unknown): Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Doc) : {};
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const asStrings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Millis from a number, Firestore Timestamp or ISO string; null otherwise. */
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

/** A vouched claim this close to the server's time stands, so an honest turn-in's commit lag never moves it. */
export const TURN_IN_SLACK_MS = 15_000;

/** The server's turn-in time when its stamp vouches for this submission, else the claim, never earlier than the stamp. */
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

/** Session fields every row carries; `assignment` supplies quiz per-class due dates. */
export function parseSessionMeta(
  kind: GradeKind,
  sessionId: string,
  session: Doc,
  assignment: Doc = {}
): SessionMeta {
  const rosterIdByClassId: Record<string, string> = {};
  for (const [classId, p] of Object.entries(asRecord(session.periodAccess))) {
    const rosterId = asString(asRecord(p).rosterId);
    if (rosterId) rosterIdByClassId[classId] = rosterId;
  }
  const classIds = [
    ...new Set([
      ...asStrings(session.classIds),
      ...asStrings([session.classId]),
    ]),
  ];
  const title =
    TITLE_FIELDS[kind].map((f) => asString(session[f])).find((t) => t) ?? '';
  return {
    kind,
    sessionId,
    assignmentId:
      kind === 'mini-app'
        ? asString(session.assignmentId) || sessionId
        : sessionId,
    ownerUid: asString(session.teacherUid),
    title,
    rosterIds: asStrings(session.rosterIds),
    classIds,
    openAt: toMillis(session.openAt),
    dueAt: toMillis(session.dueAt),
    closeAt:
      typeof session.closeAt === 'number'
        ? classCloseAt(session)
        : toMillis(session.closeAt),
    createdAt: toMillis(session.createdAt) ?? toMillis(session.startedAt),
    individualTargeting: session.individualTargeting === true,
    ...(hasStudentWindows(session) ? { studentWindows: true } : {}),
    rosterIdByClassId,
    dueAtByRosterId: numberMap(assignment.dueAtByRosterId),
    dueAtByClassId: numberMap(session.dueAtByClassId),
  };
}

/** Pointer override beats the class's due date, which beats the session's. */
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

/** One entry per turn-in: entries sharing a turn-in time are one submission re-counted, so the latest number stands. */
function onePerTurnIn(list: readonly IndexAttempt[]): IndexAttempt[] {
  const top = new Map<number, number>();
  for (const a of list)
    if (a.at > 0) top.set(a.at, Math.max(top.get(a.at) ?? a.n, a.n));
  return list.filter((a) => a.at <= 0 || top.get(a.at) === a.n);
}

/** Adds this attempt's score to the ledger kept on the row; a regrade replaces the same attempt. */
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
  assigned: boolean;
  pointerDueAt: number | null;
  /** The student's own close, off their pointer. */
  pointerCloseAt?: number | null;
  now: number;
  /** Keeps `createdAt` stable across rebuilds when the session has none. */
  previousCreatedAt?: number | null;
}

export function assembleRow(input: AssembleInput): IndexRow {
  const { meta } = input;
  let score = input.score;
  // A student-written classId outside the session's classes never picks the due date.
  const classId =
    score.classId && meta.classIds.includes(score.classId)
      ? score.classId
      : meta.classIds.length === 1
        ? meta.classIds[0]
        : null;
  const dueAt = effectiveDueAt(meta, classId, input.pointerDueAt);
  const attempts = isCompletionOnly(meta.kind)
    ? []
    : mergeAttempts(input.previousAttempts, score);
  // During a retake the cell keeps the last submitted attempt (D11).
  const last = attempts[attempts.length - 1];
  if (score.state === 'in-progress' && last) {
    score = {
      ...score,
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
    rawPct: score.rawPct,
    points: score.points,
    max: score.max,
    state: score.state === 'in-progress' ? 'not-attempted' : score.state,
    submittedAt: score.submittedAt,
    dueAt,
    openAt: meta.openAt,
    closeAt: studentCloseAt(
      { closeAt: meta.closeAt },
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
    schemaVersion: GRADE_INDEX_SCHEMA_VERSION,
    updatedAt: input.now,
  };
}

// ── Question-based scoring (quiz, video activity) ─────────────────────────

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
  fibAnswersByQuestion?: Record<string, FibExtras>;
  sectionsRaw?: unknown;
  /** Teacher picks of which answers count, by choose-N section id. */
  countedChoices?: Record<string, string[]>;
  /** Server-imported paper response (paperBatchId / paperWrittenBatchId), so its `paperTranscript` is trusted. */
  paperAttested?: boolean;
  /** Hybrid paper quiz: written questions answered on a printed sheet. */
  paperWrittenQuestionIds?: readonly string[];
  /** The response doc id; fixes the student's random numbers. */
  responseKey?: string;
  /** The Modified version the student gets; a typed-number answer on the key grades them. */
  modificationLevel?: ServedModificationLevel;
  /** The session uses the extra-pick choose-all rule. */
  extraPickScoring?: boolean;
}

export interface QuestionScore {
  earned: number;
  max: number;
  awaiting: boolean;
  noKey: boolean;
  evidence: TargetEvidence[];
}

/** Points, max and per-target evidence for one attempt over its served questions. */
export function scoreQuestions(input: QuestionScoreInput): QuestionScore {
  const total = scoreResponseTotal({
    questions: input.questions,
    answers: input.answers,
    servedQuestionIds: input.servedQuestionIds,
    sections: parseChooseSections(input.sectionsRaw),
    countedChoices: input.countedChoices,
    manualGrades: input.manualGrades,
    fibAnswersFor: (id) => input.fibAnswersByQuestion?.[id],
    paperAttested: input.paperAttested,
    extraPickScoring: input.extraPickScoring,
    paperWrittenQuestionIds: input.paperWrittenQuestionIds,
    calcKey: input.responseKey,
    modificationLevel: input.modificationLevel ?? 0,
  });
  const evidence = new Map<string, TargetEvidence>();
  for (const t of total.questions) {
    // Evidence only from graded work; unanswered questions still count against the target.
    if (!t.counted || t.state === 'awaiting-grade' || t.state === 'no-key')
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
    noKey: total.noKey,
    evidence: [...evidence.values()].sort((a, b) =>
      a.targetId < b.targetId ? -1 : a.targetId > b.targetId ? 1 : 0
    ),
  };
}

/** Key questions, with teacher-private tags from the assignment snapshot filled in. */
export function keyQuestions(
  keyRaw: unknown,
  snapshotRaw: unknown = [],
  publicRaw: unknown = []
): GroupQuestion[] {
  const snapshotTargets = new Map<string, GroupQuestion['targets']>();
  for (const entry of Array.isArray(snapshotRaw) ? snapshotRaw : []) {
    const parsed = parsePublicQuestion(entry);
    if (parsed && parsed.targets.length > 0)
      snapshotTargets.set(parsed.id, parsed.targets);
  }
  const fromKey = (Array.isArray(keyRaw) ? keyRaw : [])
    .map(parseSyncedQuestion)
    .filter((q): q is GroupQuestion => q !== null);
  const base =
    fromKey.length > 0
      ? fromKey
      : (Array.isArray(publicRaw) ? publicRaw : [])
          .map(parsePublicQuestion)
          .filter((q): q is GroupQuestion => q !== null);
  const seen = new Set<string>();
  return base
    .filter((q) => (seen.has(q.id) ? false : (seen.add(q.id), true)))
    .map((q) =>
      q.targets.length === 0 && snapshotTargets.has(q.id)
        ? { ...q, targets: snapshotTargets.get(q.id) ?? [] }
        : q
    );
}

/** A stored score is a whole percent; when the exact points round to it, use them so 30/43 stays 30 and not 70% of 43. */
function exactStored(
  stored: number,
  q: QuestionScore
): { rawPct: number; points: number } | null {
  if (q.awaiting || q.noKey || q.max <= 0) return null;
  const pct = (q.earned / q.max) * 100;
  if (Math.round(pct) !== Math.round(stored)) return null;
  return { rawPct: round2(pct), points: q.earned };
}

function pctOf(earned: number, max: number): number | null {
  return max > 0 ? Math.round((earned / max) * 100) : null;
}

/** Mirrors getAssignmentWidgetKind: Review sessions stay out of the gradebook (QUIZ_REVIEW_SPLIT D13). */
export function isReviewQuiz(session: Doc, assignment: Doc = {}): boolean {
  const pick = (f: string) => asString(session[f]) || asString(assignment[f]);
  const widgetKind = pick('widgetKind');
  if (widgetKind === 'quiz' || widgetKind === 'review') {
    return widgetKind === 'review';
  }
  if (pick('mode') === 'view-only') return false;
  return ['teacher', 'auto', 'game'].includes(pick('sessionMode'));
}

/** Per-student publish: a `resultsOverride` wins over the session's publish state. */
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
  /** The Modified version the teacher gave this student; 0 for the original. */
  modificationLevel?: (
    studentUid: string,
    response?: Doc
  ) => ServedModificationLevel;
  /** Stacks printed for modification groups. */
  paperCopyBatchIds?: ReadonlySet<string>;
}

/** Quiz: stored `score` (publish or score-on-submit) when present, else computed live against the key. */
export function scoreQuizResponse(
  session: Doc,
  response: Doc,
  ctx: QuizContext,
  responseKey?: string
): RowScore {
  const status = asString(response.status);
  const parsed = parseCompletedResponse(response);
  const studentUid = parsed.studentUid;
  const completed = status === 'completed';
  const attemptsDone =
    typeof response.completedAttempts === 'number'
      ? response.completedAttempts
      : completed
        ? 1
        : 0;
  const served = parsed.servedQuestionIds?.length
    ? parsed.servedQuestionIds
    : ctx.overrideQuestionIds(studentUid);
  const q = scoreQuestions({
    questions: ctx.questions,
    answers: parsed.answers,
    servedQuestionIds: served,
    manualGrades: parsed.manualGrades,
    fibAnswersByQuestion: ctx.fibAnswersByStudent(studentUid),
    modificationLevel: ctx.modificationLevel?.(studentUid, response) ?? 0,
    sectionsRaw: session.sections,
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
          ? round2((stored / 100) * max)
          : q.earned
        : null,
    max,
    state,
    submittedAt,
    attemptNumber: Math.max(attemptsDone, 1),
  };
}

/** First VA entry per question by list position; client answeredAt and takeIndex never pick the graded one. */
export function firstVaEntries<T extends Record<string, unknown>>(
  answers: T[]
): T[] {
  const seen = new Set<unknown>();
  return answers.filter(
    (a) => !seen.has(a.questionId) && !!seen.add(a.questionId)
  );
}

/** Video activity: stored `score` after publish, else live from the key; a key-less question earns nothing. */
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
  // A teacher-paced live session only scores the questions it asked.
  const live = asRecord(session.live);
  // A short answer is teacher-marked, like a Quiz written answer.
  const q = scoreQuestions({
    questions: questions.map((x) =>
      x.type === 'SA' ? { ...x, type: 'free-response' } : x
    ),
    answers,
    servedQuestionIds:
      Object.keys(live).length > 0
        ? asStrings(live.askedQuestionIds)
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
  // Unpublish leaves `score` on the response, so only the publish fields decide.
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
  // A key-less question earns 0, as the answer check and Publish grade it.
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
        ? round2((rawPct / 100) * max)
        : null,
    max,
    state: rawPct === null ? 'awaiting-grade' : 'scored',
    submittedAt: trustedTurnInMs(response, 'completedAt'),
    attemptNumber: Math.max(attemptsDone, 1),
  };
}

/** Step id → tags from the assignment's frozen `stepTargets` map. */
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

/** One point per tagged question step; an answer not yet marked right or wrong gives no evidence. */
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

/** Guided learning: gradable steps are the ones carrying a question; one point each, scored once publish stores `score`. */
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
  // `isCorrect` is student-writable until publish grades from the key, so only a stored score counts.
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
      rawPct !== null && max !== null ? round2((rawPct / 100) * max) : null,
    max,
    state: rawPct === null ? 'awaiting-grade' : 'scored',
    // The server's stamp, never the student's own earlier completedAt.
    submittedAt: trustedTurnInMs(response, 'completedAt') ?? completedAt,
    attemptNumber: null,
  };
}

/** Flashcards check mode: server-written `score` correct out of `total`. */
export function scoreFlashcardProgress(session: Doc, progress: Doc): RowScore {
  const submittedAt = toMillis(progress.submittedAt);
  const total = typeof progress.total === 'number' ? progress.total : null;
  const correct = typeof progress.score === 'number' ? progress.score : null;
  const scored = submittedAt !== null && total !== null && correct !== null;
  return {
    classId: asString(progress.classId) || null,
    published: isPublished(session, progress),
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
    attemptNumber: null,
  };
}

/** Projects: one grade per group; a member override replaces the group's points. */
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

/** Writing (D14): the returned score that counts, out of the points total or the rubric total; turned-in work awaits one. */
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
    // Response grades are written only at Return, which is when the student sees them.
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

/** Completion-only kinds: a checkmark once any submission exists. */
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

/** Mini App results v2: the best attempt's score, or null when it has none (D13). */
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
  // An app-graded score and max are the student's payload; they wait for the teacher's mark.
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
    // With answers hidden the student never got this score back (D9), so it waits for the teacher to publish.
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

/** Kind is part of the id so a same-id session of another kind never holds this row. */
export const rowId = (
  kind: string,
  sessionId: string,
  studentUid: string
): string => `${kind}__${sessionId}__${studentUid}`;

/** Pre-kind row id; also the `gradebook_marks` id. */
export const legacyRowId = (sessionId: string, studentUid: string): string =>
  `${sessionId}__${studentUid}`;
