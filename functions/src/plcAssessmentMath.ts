import { scoreCategorize } from './shared/quizCategorize';
import { gradeVaPoints } from './videoActivityGrade';
import {
  calcAnswerAccepted,
  calcModifiedNeedsAnswer,
  parseCalcSpec,
  withCalcValues,
  type CalcSpec,
} from './shared/quizCalculated';
import {
  calcForLevel,
  servedLevelOf,
  modifiedPartsFor,
} from './shared/quizModificationLevels';
import {
  notChosenIds,
  notScoredIds,
  type ChooseSection,
} from './quizSectionsChosen';
import { scoreResponseTotal, type QuestionTotal } from './quizResponseTotal';
import {
  fibExtrasParts,
  fibLenientAccepts,
  type FibExtras,
} from './shared/quizFibMatch';
import { isRecord, asString } from './utils/guards';
import type { MediaArtifact, ResponseMedia } from './quizMediaSlots';
import { normalizeAnswerText } from './utils/normalizeAnswerText';

export const AGGREGATE_SCHEMA_VERSION = 12;

export const SCORE_BAND_MINS = [90, 80, 60, 0] as const;

export interface AggregateScoreBand {
  min: number;
  max: number;
  count: number;
}

export function bucketScores(scores: number[]): AggregateScoreBand[] {
  const bands = SCORE_BAND_MINS.map((min, i) => ({
    min,
    max: i === 0 ? 100 : SCORE_BAND_MINS[i - 1] - 1,
    count: 0,
  }));
  for (const score of scores) {
    const band = bands.find((b) => score >= b.min) ?? bands[bands.length - 1];
    band.count++;
  }
  return bands;
}

export type LearningTargetKind = 'standard' | 'plc' | 'personal';

export interface QuestionTargetSnapshot {
  id: string;
  kind: LearningTargetKind;
  ownerId?: string;
  code?: string;
  label: string;
  standardIds?: string[];
  parentId?: string;
  parentLabel?: string;
}

export interface GroupQuestion {
  id: string;
  text: string;
  type: string;
  points: number;
  choices: string[];
  correctAnswer: string | null;
  alternateAnswers?: string[];
  blankAlternates?: { answers: string[] }[];
  allowPartialCredit: boolean;
  rubricCriterionIds: string[];
  modifiedRubricCriterionIds?: string[];
  level2RubricCriterionIds?: string[];
  targets: QuestionTargetSnapshot[];
  dok?: number;
  calc?: CalcSpec;
  calcValues?: Record<string, number>;
  extraPickScoring?: boolean;
  partGroup?: string;
  needsPartA?: boolean;
  orderingByPosition?: boolean;
  partGateClosed?: boolean;
  teacherScored?: boolean;
  recording?: boolean;
  video?: boolean;
}

function parseDok(raw: unknown): number | undefined {
  return typeof raw === 'number' &&
    Number.isInteger(raw) &&
    raw >= 1 &&
    raw <= 4
    ? raw
    : undefined;
}

export interface SyncedQuestions {
  questions?: unknown;
}

export interface ManualGrade {
  pointsAwarded: number;
  scoredCriterionIds: string[];
  override?: true;
}

export function trustedPaperTranscript(
  question: Pick<GroupQuestion, 'type'>,
  paperAttested: boolean | undefined,
  answer: Pick<RawAnswer, 'paperTranscript' | 'paperScanId'> | undefined
): RawAnswer['paperTranscript'] {
  if (paperAttested !== true) return undefined;
  if (question.type === 'FIB' && answer?.paperScanId === undefined)
    return undefined;
  return answer?.paperTranscript;
}

export const paperAnswerOwed = (state: RawAnswer['paperTranscript']): boolean =>
  state === 'pending' || state === 'image';

export interface RawAnswer {
  questionId: string;
  answer: string;
  answeredAt?: number;
  isCorrect?: boolean;
  status?: 'draft' | 'submitted';
  unresponded?: unknown;
  takeIndex?: number;
  paperTranscript?: 'pending' | 'blank' | 'done' | 'image';
  paperScanId?: string;
  artifacts?: MediaArtifact[];
}

export interface CompletedResponse {
  studentUid: string;
  answers: RawAnswer[];
  score: number | null;
  servedQuestionIds?: string[];
  classPeriod?: string;
  classId?: string;
  paperAttested?: boolean;
  manualGrades?: Record<string, ManualGrade>;
  excusedQuestionIds?: string[];
  media?: ResponseMedia;
  countedChoices?: Record<string, string[]>;
  responseKey?: string;
  modificationLevel?: unknown;
}

export interface ServedOverride {
  language?: string;
  modifiedQuestions?: boolean;
  modificationLevel?: 2;
}

export interface SessionInput {
  id: string;
  teacherUid: string;
  teacherName: string;
  publicQuestions: unknown[];
  questionSnapshot?: unknown[];
  responses: CompletedResponse[];
  modifiedWording?: boolean;
  scorePublishedAt: number | null;
  localizedFibAnswers?: Record<string, Record<string, string[]>>;
  lenientFibLocales?: string[];
  overridesByStudentUid?: Record<string, ServedOverride>;
  servedLanguageByStudentUid?: Record<string, string>;
  sections?: ChooseSection[];
  paperWrittenQuestionIds?: string[];
  extraPickScoring?: boolean;
  unshownQuestionIds?: string[];
}

export const ANY_LOCALE = '*';

const cleanFibList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((a): a is string => typeof a === 'string' && a.trim() !== '')
    : [];

export function fibExtrasFor(
  byLocale: Record<string, unknown> | undefined,
  locale: string | undefined,
  lenientLocales: readonly string[] | undefined
): FibExtras {
  const accepted = cleanFibList(byLocale?.[ANY_LOCALE]);
  const translated =
    locale && locale !== ANY_LOCALE ? cleanFibList(byLocale?.[locale]) : [];
  return locale && translated.length > 0 && lenientLocales?.includes(locale)
    ? { answers: translated, exact: accepted, lenientLocale: locale }
    : [...translated, ...accepted];
}

export function servedFibAnswers(
  session: Pick<
    SessionInput,
    | 'localizedFibAnswers'
    | 'overridesByStudentUid'
    | 'servedLanguageByStudentUid'
    | 'lenientFibLocales'
  >,
  studentUid: string,
  questionId: string
): FibExtras {
  return fibExtrasFor(
    session.localizedFibAnswers?.[questionId],
    session.overridesByStudentUid?.[studentUid]?.language ??
      session.servedLanguageByStudentUid?.[studentUid],
    session.lenientFibLocales
  );
}

export type AssessmentKind = 'quiz' | 'video-activity' | 'flashcard-check';

export interface ComputeInput {
  assessmentId: string;
  title: string;
  kind: 'quiz' | 'video-activity';
  groupQuestions: GroupQuestion[];
  sessions: SessionInput[];
}

export interface AggregateChoiceRow {
  label: string;
  count: number;
  isCorrect: boolean;
}

export type QuestionScoring = 'points' | 'binary';

export interface AggregatePerQuestion {
  questionId: string;
  text: string;
  scoring: QuestionScoring;
  correctPercent: number;
  points: number;
  incorrectPercent: number | null;
  answered: number;
  graded: number;
  correct: number;
  pointsEarned: number;
  pointsPossible: number;
  servedCount: number;
  choiceDistribution: AggregateChoiceRow[];
}

export interface AggregateTargetRow {
  targetId: string;
  kind: LearningTargetKind;
  code?: string;
  label: string;
  questionIds: string[];
  attempted: number;
  correctPercent: number;
  lowSample: boolean;
}

export interface AggregatePerTeacher {
  teacherUid: string;
  teacherName: string;
  classCount: number;
  averagePercent: number;
  studentCount: number;
}

export interface AggregatePayload {
  assessmentId: string;
  schemaVersion: number;
  title: string;
  kind: AssessmentKind;
  teacherCount: number;
  studentCount: number;
  teamAveragePercent: number;
  scoredStudentCount: number;
  scoreDistribution: AggregateScoreBand[];
  sessionCount: number;
  linkedSessionCount: number;
  publishedSessionCount: number;
  computedFromSessionIds: string[];
  alignment: 'byId' | 'positional';
  alignmentWarning?: string;
  perQuestion: AggregatePerQuestion[];
  perTarget: AggregateTargetRow[];
  perStandard: AggregateTargetRow[];
  perDok?: AggregateTargetRow[];
  contributorUids: string[];
  perTeacher: AggregatePerTeacher[];
}

export const ALIGNMENT_WARNING =
  'Some linked sessions had a different question count and were matched by position; per-question counts may be incomplete.';

function asFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
}

function parseTarget(raw: unknown): QuestionTargetSnapshot | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const label = asString(r.label);
  if (
    id.length === 0 ||
    label.length === 0 ||
    (r.kind !== 'standard' && r.kind !== 'plc' && r.kind !== 'personal')
  ) {
    return null;
  }
  return {
    id,
    kind: r.kind,
    label,
    ...(asString(r.ownerId) ? { ownerId: asString(r.ownerId) } : {}),
    ...(asString(r.code) ? { code: asString(r.code) } : {}),
    ...(asStringArray(r.standardIds).length > 0
      ? { standardIds: asStringArray(r.standardIds) }
      : {}),
    ...(asString(r.parentId) ? { parentId: asString(r.parentId) } : {}),
    ...(asString(r.parentLabel)
      ? { parentLabel: asString(r.parentLabel) }
      : {}),
  };
}

const STANDARD_TAG_MARKER = ':std:';

function parentStandardTag(
  target: QuestionTargetSnapshot
): QuestionTargetSnapshot | null {
  if (!target.parentId) return null;
  const marker = target.parentId.indexOf(STANDARD_TAG_MARKER);
  const code =
    marker >= 0
      ? target.parentId.slice(marker + STANDARD_TAG_MARKER.length)
      : target.parentId;
  return {
    id: target.parentId,
    kind: 'standard',
    code,
    label: target.parentLabel ?? code,
  };
}

export function parseTargets(raw: unknown): QuestionTargetSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, QuestionTargetSnapshot>();
  for (const value of raw) {
    const target = parseTarget(value);
    if (target) byId.set(target.id, target);
  }
  return Array.from(byId.values());
}

function parseRubricCriterionIds(raw: unknown): string[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const criteria = (raw as Record<string, unknown>).criteria;
  if (!Array.isArray(criteria)) return [];
  return criteria
    .map((c) =>
      typeof c === 'object' && c !== null
        ? asString((c as Record<string, unknown>).id)
        : ''
    )
    .filter((id) => id.length > 0);
}

function teacherScoredField(
  r: Record<string, unknown>
): Pick<GroupQuestion, 'teacherScored'> {
  return r.type === 'free-response' && r.teacherScored === true
    ? { teacherScored: true }
    : {};
}

const recordingField = (
  r: Record<string, unknown>
): Pick<GroupQuestion, 'recording'> => (r.recording ? { recording: true } : {});

function partFieldsOf(
  r: Record<string, unknown>
): Pick<GroupQuestion, 'partGroup' | 'needsPartA' | 'orderingByPosition'> {
  return {
    ...(typeof r.partGroup === 'string' && r.partGroup
      ? { partGroup: r.partGroup }
      : {}),
    ...(r.needsPartA === true ? { needsPartA: true } : {}),
    ...(r.orderingCredit === 'position' ? { orderingByPosition: true } : {}),
  };
}

export function parseSyncedQuestion(raw: unknown): GroupQuestion | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  if (id.length === 0) return null;
  const type = asString(r.type);
  const correctAnswer = asString(r.correctAnswer);
  const choices =
    type === 'MC'
      ? [correctAnswer, ...asStringArray(r.incorrectAnswers)].filter(
          (c) => c.length > 0
        )
      : type === 'MA'
        ? [
            ...multiAnswerParts(correctAnswer),
            ...asStringArray(r.incorrectAnswers),
          ].filter((c) => c.trim().length > 0)
        : [];
  return {
    id,
    text: asString(r.text),
    type,
    points: asFiniteNumber(r.points) ?? 1,
    choices,
    correctAnswer: correctAnswer.length > 0 ? correctAnswer : null,
    ...(type === 'FIB'
      ? {
          alternateAnswers: asStringArray(r.alternateAnswers).filter(
            (a) => a.trim().length > 0
          ),
          ...(Array.isArray(r.blankAlternates)
            ? {
                blankAlternates: r.blankAlternates.map((b: unknown) => ({
                  answers: asStringArray(
                    typeof b === 'object' && b !== null
                      ? (b as Record<string, unknown>).answers
                      : undefined
                  ),
                })),
              }
            : {}),
        }
      : {}),
    allowPartialCredit: r.allowPartialCredit === true,
    ...partFieldsOf(r),
    ...teacherScoredField(r),
    ...recordingField(r),
    rubricCriterionIds: parseRubricCriterionIds(r.rubricSnapshot),
    ...(r.modifiedRubricSnapshot
      ? {
          modifiedRubricCriterionIds: parseRubricCriterionIds(
            r.modifiedRubricSnapshot
          ),
        }
      : {}),
    ...(isRecord(r.modifiedLevel2) && r.modifiedLevel2.rubricSnapshot
      ? {
          level2RubricCriterionIds: parseRubricCriterionIds(
            r.modifiedLevel2.rubricSnapshot
          ),
        }
      : {}),
    targets: parseTargets(r.targets),
    ...(parseDok(r.dok) ? { dok: parseDok(r.dok) } : {}),
    ...(type === 'FIB' && parseCalcSpec(r.calc)
      ? { calc: syncedCalc(parseCalcSpec(r.calc) as CalcSpec, r) }
      : {}),
  };
}

function syncedCalc(calc: CalcSpec, r: Record<string, unknown>): CalcSpec {
  if (calc.level2Answer) return calc;
  const level2 = modifiedPartsFor(
    {
      ...(typeof r.modifiedText === 'string'
        ? { modifiedText: r.modifiedText }
        : {}),
      calc,
      ...(isRecord(r.modifiedLevel2)
        ? { modifiedLevel2: r.modifiedLevel2 }
        : {}),
    },
    2
  );
  return level2.answer &&
    calcModifiedNeedsAnswer(level2.text, calc, asString(r.text))
    ? { ...calc, level2Answer: level2.answer }
    : calc;
}

export function parsePublicQuestion(raw: unknown): GroupQuestion | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  if (id.length === 0) return null;
  const type = asString(r.type);
  return {
    id,
    text: asString(r.text),
    type,
    points: asFiniteNumber(r.points) ?? 1,
    choices:
      type === 'MC' || type === 'MA'
        ? asStringArray(Array.isArray(r.choices) ? r.choices : r.options)
        : [],
    correctAnswer: null,
    allowPartialCredit: false,
    rubricCriterionIds: [],
    ...teacherScoredField(r),
    ...recordingField(r),
    targets: parseTargets(r.targets),
  };
}

export function publicQuestionIds(publicQuestions: unknown[]): string[] {
  return publicQuestions
    .map(parsePublicQuestion)
    .filter((q): q is GroupQuestion => q !== null)
    .map((q) => q.id);
}

const PACED_MODES = new Set(['teacher', 'auto', 'game']);

function shownThroughIndex(session: Record<string, unknown>): number | null {
  const current = session.currentQuestionIndex;
  if (typeof current !== 'number' || !Number.isFinite(current)) return null;
  const reached = session.reachedQuestionIndex;
  return typeof reached === 'number' && Number.isFinite(reached)
    ? Math.max(current, reached)
    : current;
}

export function unshownQuizQuestionIds(
  session: Record<string, unknown>
): string[] {
  if (session.status !== 'ended') return [];
  if (!PACED_MODES.has(session.sessionMode as string)) return [];
  if (Array.isArray(session.bankSlots) && session.bankSlots.length > 0)
    return [];
  const index = shownThroughIndex(session);
  const questions = Array.isArray(session.publicQuestions)
    ? (session.publicQuestions as unknown[])
    : [];
  if (index === null) return [];
  if (index >= questions.length - 1) return [];
  return questions
    .slice(Math.max(0, Math.floor(index) + 1))
    .map((q) => {
      const id = (q as Record<string, unknown> | null)?.id;
      return typeof id === 'string' ? id : '';
    })
    .filter((id) => id.length > 0);
}

function unreachedQuestionIds(
  unshown: readonly string[],
  responses: readonly CompletedResponse[]
): Set<string> {
  const out = new Set(unshown);
  if (out.size === 0) return out;
  for (const r of responses)
    for (const a of Array.isArray(r.answers) ? r.answers : [])
      if (typeof a?.questionId === 'string' && a.unresponded !== 'abandoned')
        out.delete(a.questionId);
  return out;
}

function publicCalcSeeds(publicQuestions: unknown[]): Map<string, string> {
  const seeds = new Map<string, string>();
  for (const raw of publicQuestions) {
    if (typeof raw !== 'object' || raw === null) continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.id === 'string' && typeof r.calcSeed === 'string')
      seeds.set(r.id, r.calcSeed);
  }
  return seeds;
}

function mergeTargets(
  existing: QuestionTargetSnapshot[],
  incoming: QuestionTargetSnapshot[]
): QuestionTargetSnapshot[] {
  const byId = new Map(existing.map((target) => [target.id, target]));
  for (const target of incoming) byId.set(target.id, target);
  return Array.from(byId.values());
}

function parseQuestionTargetSnapshot(
  raw: unknown
): { id: string; targets: QuestionTargetSnapshot[]; dok?: number } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  if (!id) return null;
  const dok = parseDok(r.dok);
  return { id, targets: parseTargets(r.targets), ...(dok ? { dok } : {}) };
}

export function resolveGroupQuestions(
  synced: SyncedQuestions | null,
  publicQuestions: unknown[],
  questionSnapshot: unknown[] = [],
  assignmentKeys: unknown[] = [],
  kind: 'quiz' | 'video-activity' = 'quiz'
): GroupQuestion[] {
  const va = kind === 'video-activity';
  const questions = new Map<string, GroupQuestion>();
  const targetsEdited = new Set<string>();
  if (synced && Array.isArray(synced.questions)) {
    for (const raw of synced.questions) {
      if (isRecord(raw) && raw.targetsEdited === true)
        targetsEdited.add(asString(raw.id));
      const parsed = parseSyncedQuestion(va ? vaQuestionRaw(raw) : raw);
      if (parsed) questions.set(parsed.id, parsed);
    }
  }
  for (const raw of publicQuestions) {
    const parsed = parsePublicQuestion(raw);
    if (!parsed) continue;
    const existing = questions.get(parsed.id);
    if (existing) {
      if (!targetsEdited.has(parsed.id))
        existing.targets = mergeTargets(existing.targets, parsed.targets);
      if (parsed.recording) existing.recording = true;
    } else {
      questions.set(parsed.id, parsed);
    }
  }
  for (const raw of questionSnapshot) {
    const snapshot = parseQuestionTargetSnapshot(raw);
    if (!snapshot) continue;
    const question = questions.get(snapshot.id);
    if (question) {
      if (!targetsEdited.has(snapshot.id))
        question.targets = mergeTargets(question.targets, snapshot.targets);
      if (snapshot.dok && !question.dok) question.dok = snapshot.dok;
    }
  }
  for (const raw of assignmentKeys) {
    const keyed = parseSyncedQuestion(va ? vaQuestionRaw(raw) : raw);
    const question = keyed ? questions.get(keyed.id) : undefined;
    if (keyed && question && question.correctAnswer === null) {
      if (keyed.correctAnswer === null) continue;
      questions.set(keyed.id, {
        ...question,
        points: keyed.points,
        choices: question.choices.length > 0 ? question.choices : keyed.choices,
        correctAnswer: keyed.correctAnswer,
        alternateAnswers: keyed.alternateAnswers,
        blankAlternates: keyed.blankAlternates,
        allowPartialCredit: keyed.allowPartialCredit,
        partGroup: keyed.partGroup,
        needsPartA: keyed.needsPartA,
        orderingByPosition: keyed.orderingByPosition,
      });
    }
  }
  const all = Array.from(questions.values());
  return va
    ? all.map((q) => ({
        ...q,
        video: true,
        ...(q.type === 'SA' ? { type: 'free-response' } : {}),
      }))
    : all;
}

function vaQuestionRaw(raw: unknown): unknown {
  if (!isRecord(raw) || raw.alternateAnswers !== undefined) return raw;
  return Array.isArray(raw.acceptableVariants)
    ? { ...raw, alternateAnswers: raw.acceptableVariants }
    : raw;
}

export interface Alignment {
  mode: 'byId' | 'positional';
  map: Map<string, string>;
  countMismatch: boolean;
}

export function alignSessionQuestions(
  groupIds: string[],
  sessionQuestionIds: string[]
): Alignment {
  const groupSet = new Set(groupIds);
  const map = new Map<string, string>();
  if (sessionQuestionIds.every((id) => groupSet.has(id))) {
    for (const id of sessionQuestionIds) map.set(id, id);
    return { mode: 'byId', map, countMismatch: false };
  }
  sessionQuestionIds.forEach((id, i) => {
    if (i < groupIds.length) map.set(id, groupIds[i]);
  });
  return {
    mode: 'positional',
    map,
    countMismatch: sessionQuestionIds.length !== groupIds.length,
  };
}

export function selectRepresentativeAnswers(
  answers: RawAnswer[]
): Map<string, RawAnswer> {
  return latestEntries(
    answers.filter(
      (a) =>
        a.status !== 'draft' &&
        (a.unresponded === undefined || a.unresponded === null)
    )
  );
}

function latestEntries(answers: readonly RawAnswer[]): Map<string, RawAnswer> {
  const sorted = answers
    .filter((a) => typeof a.questionId === 'string' && a.questionId.length > 0)
    .sort((a, b) => {
      const ai = a.takeIndex ?? 0;
      const bi = b.takeIndex ?? 0;
      if (ai !== bi) return bi - ai;
      return (a.answeredAt ?? 0) - (b.answeredAt ?? 0);
    });
  const byQuestion = new Map<string, RawAnswer>();
  for (const a of sorted) {
    if (!byQuestion.has(a.questionId)) byQuestion.set(a.questionId, a);
  }
  return byQuestion;
}

export interface BlankZeroContext {
  answers: readonly RawAnswer[];
  notScored: ReadonlySet<string>;
  excused: ReadonlySet<string>;
  graded: ReadonlySet<string>;
}

export function blankZeroGrades(
  totals: readonly QuestionTotal[],
  context: BlankZeroContext
): Map<string, LocalGrade> {
  const out = new Map<string, LocalGrade>();
  if (!context.answers.some((a) => a.unresponded !== 'abandoned')) return out;
  const latest = latestEntries(context.answers);
  for (const t of totals) {
    const id = t.question.id;
    if (!t.counted || (t.answer && hasSubmittedContent(t.answer.answer)))
      continue;
    if (latest.get(id)?.unresponded === 'paper-unclear') continue;
    if (context.notScored.has(id) || context.excused.has(id)) continue;
    if (t.state === 'awaiting-grade' || t.state === 'no-key') continue;
    if (t.question.type === 'free-response') {
      if (t.answer || context.graded.has(id)) out.set(id, t.grade);
      continue;
    }
    out.set(
      id,
      t.grade.state === 'scored'
        ? t.grade
        : { ...t.grade, isCorrect: false, pointsEarned: 0 }
    );
  }
  return out;
}

export type LocalGradeState =
  'scored' | 'not-attempted' | 'awaiting-grade' | 'no-key';

export interface LocalGrade {
  isCorrect: boolean;
  pointsEarned: number;
  pointsMax: number;
  state: LocalGradeState;
  excused?: true;
  awaitsRecording?: true;
}

function multiAnswerParts(value: string): string[] {
  return (value ?? '').split('|').filter((s) => s.trim().length > 0);
}

export function scoreMultiAnswerServer(
  correctAnswer: string,
  incorrectAnswers: readonly string[],
  studentAnswer: string,
  extraPicks = false
): { fraction: number; exact: boolean } {
  const right = new Set(
    multiAnswerParts(correctAnswer).map(normalizeAnswerText)
  );
  const wrongTotal = new Set(
    incorrectAnswers
      .map(normalizeAnswerText)
      .filter((s) => s.length > 0 && !right.has(s))
  ).size;
  const given = new Set(
    (studentAnswer ?? '')
      .split('|')
      .filter((s) => s.length > 0)
      .map(normalizeAnswerText)
  );
  given.delete('');
  let rightPicked = 0;
  let wrongPicked = 0;
  for (const g of given) {
    if (right.has(g)) rightPicked++;
    else wrongPicked++;
  }
  if (right.size === 0) return { fraction: 0, exact: false };
  const exact = rightPicked === right.size && wrongPicked === 0;
  if (extraPicks) {
    if (exact) return { fraction: 1, exact };
    if (
      wrongTotal > 0 &&
      rightPicked === right.size &&
      wrongPicked >= wrongTotal
    )
      return { fraction: 0, exact };
    const extra = Math.max(0, rightPicked + wrongPicked - right.size);
    return { fraction: Math.max(0, (rightPicked - extra) / right.size), exact };
  }
  const wrongDenominator = Math.max(wrongTotal, wrongPicked);
  const penalty = wrongDenominator === 0 ? 0 : wrongPicked / wrongDenominator;
  const fraction = Math.max(0, rightPicked / right.size - penalty);
  return { fraction: exact ? 1 : fraction, exact };
}

export const MAX_ANSWER_CHARS = 100_000;

export function capAnswer(answer: string): string {
  return answer.length > MAX_ANSWER_CHARS
    ? answer.slice(0, MAX_ANSWER_CHARS)
    : answer;
}

export function stripMarkupTags(input: string): string {
  const out: string[] = [];
  const open: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '<') {
      open.push(out.length);
      out.push(ch);
    } else if (ch === '>' && open.length > 0) {
      out.length = open.pop() as number;
    } else {
      out.push(ch);
    }
  }
  return out.join('');
}

function hasSubmittedContent(answer: string): boolean {
  const stripped = stripMarkupTags(answer ?? '');
  return (
    stripped
      .replace(/&nbsp;/gi, ' ')
      .split(FIB_BLANK_SEP)
      .join('')
      .trim().length > 0
  );
}

export const FIB_BLANK_SEP = '\u001F';

export function scoreFibBlanksServer(
  question: Pick<GroupQuestion, 'blankAlternates'> & { correctAnswer: string },
  studentAnswer: string,
  extra: FibExtras = []
): { correct: number; total: number } {
  const mains = question.correctAnswer.split(FIB_BLANK_SEP);
  const typed = studentAnswer.split(FIB_BLANK_SEP);
  const parts = fibExtrasParts(extra);
  const blank = (list: readonly string[], i: number) =>
    list.map((e) => e.split(FIB_BLANK_SEP)[i] ?? '');
  let correct = 0;
  mains.forEach((main, i) => {
    const raw = typed[i] ?? '';
    const t = normalizeAnswerText(raw);
    if (t === '') return;
    const keys = [main, ...(question.blankAlternates?.[i]?.answers ?? [])];
    const translated = blank(parts.answers, i);
    const exact = blank(parts.exact, i);
    const ok = parts.lenientLocale
      ? fibLenientAccepts(
          raw,
          keys,
          { ...parts, answers: translated, exact },
          normalizeAnswerText
        )
      : [...keys, ...translated, ...exact].some(
          (a) => a.trim() !== '' && normalizeAnswerText(a) === t
        );
    if (ok) correct++;
  });
  return { correct, total: mains.length };
}

function longestOrderedSubsequenceLength(
  correct: string[],
  given: string[]
): number {
  const correctNorm = correct.map(normalizeAnswerText);
  const used = new Array<boolean>(correct.length).fill(false);
  const seq: number[] = [];
  for (const g of given) {
    const target = normalizeAnswerText(g);
    let chosen = -1;
    for (let i = 0; i < correctNorm.length; i++) {
      if (!used[i] && correctNorm[i] === target) {
        chosen = i;
        break;
      }
    }
    if (chosen >= 0) {
      used[chosen] = true;
      seq.push(chosen);
    }
  }
  const tails: number[] = [];
  for (const x of seq) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return tails.length;
}

export function gradeGroupAnswer(
  question: GroupQuestion,
  studentAnswer: string,
  manual: ManualGrade | undefined,
  acceptedAnswers?: FibExtras,
  paperTranscript?: RawAnswer['paperTranscript']
): LocalGrade {
  const max = question.points;
  if (manual?.override === true && question.type !== 'free-response') {
    const awarded = Math.min(max, Math.max(0, manual.pointsAwarded));
    return {
      isCorrect: awarded === max && max > 0,
      pointsEarned: awarded,
      pointsMax: max,
      state: 'scored',
    };
  }
  const own = gradeOwnAnswer(
    question,
    studentAnswer,
    manual,
    acceptedAnswers,
    paperTranscript
  );
  return question.partGateClosed === true && question.type !== 'free-response'
    ? { ...own, isCorrect: false, pointsEarned: 0 }
    : own;
}

function gradeOwnAnswer(
  question: GroupQuestion,
  studentAnswer: string,
  manual: ManualGrade | undefined,
  acceptedAnswers?: FibExtras,
  paperTranscript?: RawAnswer['paperTranscript']
): LocalGrade {
  const max = question.points;
  const attempted = hasSubmittedContent(studentAnswer);
  if (question.type === 'FIB' && paperAnswerOwed(paperTranscript)) {
    if (manual === undefined) {
      return {
        isCorrect: false,
        pointsEarned: 0,
        pointsMax: max,
        state: 'awaiting-grade',
      };
    }
    const awarded = Math.min(max, Math.max(0, manual.pointsAwarded));
    return {
      isCorrect: awarded === max && max > 0,
      pointsEarned: awarded,
      pointsMax: max,
      state: 'scored',
    };
  }
  if (question.type === 'free-response') {
    if (manual === undefined) {
      return {
        isCorrect: false,
        pointsEarned: 0,
        pointsMax: max,
        state:
          attempted || question.teacherScored === true
            ? 'awaiting-grade'
            : 'not-attempted',
      };
    }
    const awarded = Math.min(max, Math.max(0, manual.pointsAwarded));
    const scored = new Set(manual.scoredCriterionIds);
    const covers = (ids: readonly string[] | undefined) =>
      !!ids && ids.length > 0 && ids.every((id) => scored.has(id));
    const partialRubric =
      question.rubricCriterionIds.length > 0 &&
      scored.size > 0 &&
      !covers(question.rubricCriterionIds) &&
      !covers(question.modifiedRubricCriterionIds) &&
      !covers(question.level2RubricCriterionIds);
    return {
      isCorrect: awarded === max && max > 0,
      pointsEarned: awarded,
      pointsMax: max,
      state: partialRubric ? 'awaiting-grade' : 'scored',
    };
  }
  if (question.type === 'FIB' && question.calc) {
    if (!question.calcValues) {
      return {
        isCorrect: false,
        pointsEarned: 0,
        pointsMax: max,
        state: 'no-key',
      };
    }
    const isCorrect =
      attempted &&
      calcAnswerAccepted(question.calc, question.calcValues, studentAnswer);
    return {
      isCorrect,
      pointsEarned: isCorrect ? max : 0,
      pointsMax: max,
      state: attempted ? 'scored' : 'not-attempted',
    };
  }
  if (question.correctAnswer === null) {
    return {
      isCorrect: false,
      pointsEarned: 0,
      pointsMax: max,
      state: 'no-key',
    };
  }
  const state: LocalGradeState = attempted ? 'scored' : 'not-attempted';
  if (question.video) {
    const graded = gradeVaPoints(
      {
        id: question.id,
        type: question.type || 'MC',
        correctAnswer: question.correctAnswer,
        acceptableVariants: question.alternateAnswers,
      },
      studentAnswer,
      question.allowPartialCredit
    );
    return {
      isCorrect: graded.isCorrect,
      pointsEarned: graded.fraction * max,
      pointsMax: max,
      state,
    };
  }
  const correct = normalizeAnswerText(question.correctAnswer);
  const given = normalizeAnswerText(studentAnswer);
  const partial = question.allowPartialCredit;
  if (
    question.type === 'FIB' &&
    question.correctAnswer.includes(FIB_BLANK_SEP)
  ) {
    const { correct: right, total } = scoreFibBlanksServer(
      {
        correctAnswer: question.correctAnswer,
        blankAlternates: question.blankAlternates,
      },
      studentAnswer,
      acceptedAnswers
    );
    const exact = right === total;
    return {
      isCorrect: exact,
      pointsEarned: partial ? (right / total) * max : exact ? max : 0,
      pointsMax: max,
      state,
    };
  }
  if (question.type === 'MA') {
    const right = new Set(
      multiAnswerParts(question.correctAnswer).map(normalizeAnswerText)
    );
    const score = scoreMultiAnswerServer(
      question.correctAnswer,
      question.choices.filter((c) => !right.has(normalizeAnswerText(c))),
      studentAnswer,
      question.extraPickScoring === true
    );
    const earned = partial ? score.fraction : score.exact ? 1 : 0;
    return {
      isCorrect: score.exact,
      pointsEarned: earned * max,
      pointsMax: max,
      state,
    };
  }
  if (question.type === 'Categorize') {
    const score = scoreCategorize(
      question.correctAnswer,
      studentAnswer,
      normalizeAnswerText
    );
    return {
      isCorrect: score.exact,
      pointsEarned: partial ? score.fraction * max : score.exact ? max : 0,
      pointsMax: max,
      state,
    };
  }
  if (question.type === 'Matching') {
    const splitPair = (p: string): [string, string] => {
      const sep = p.indexOf(':');
      return sep < 0 ? [p, ''] : [p.slice(0, sep), p.slice(sep + 1)];
    };
    const correctMap = new Map<string, string>();
    for (const p of correct.split('|').map(normalizeAnswerText)) {
      const [left, right] = splitPair(p);
      correctMap.set(left, right);
    }
    const seenLefts = new Set<string>();
    let matched = 0;
    for (const p of given.split('|').map(normalizeAnswerText)) {
      const [left, right] = splitPair(p);
      if (seenLefts.has(left)) continue;
      seenLefts.add(left);
      if (correctMap.get(left) === right) matched++;
    }
    const total = correctMap.size;
    if (!partial) {
      const strict = matched === total && seenLefts.size === total;
      return {
        isCorrect: strict,
        pointsEarned: strict ? max : 0,
        pointsMax: max,
        state,
      };
    }
    return {
      isCorrect: matched === total,
      pointsEarned: total === 0 ? 0 : (matched / total) * max,
      pointsMax: max,
      state,
    };
  }
  if (question.type === 'Ordering' && partial) {
    const correctItems = question.correctAnswer.split('|');
    const givenItems = studentAnswer.split('|');
    const lis = question.orderingByPosition
      ? correctItems.filter(
          (item, i) =>
            i < givenItems.length &&
            normalizeAnswerText(item) === normalizeAnswerText(givenItems[i])
        ).length
      : longestOrderedSubsequenceLength(correctItems, givenItems);
    return {
      isCorrect: lis === correctItems.length,
      pointsEarned:
        correctItems.length === 0 ? 0 : (lis / correctItems.length) * max,
      pointsMax: max,
      state,
    };
  }
  const extras = fibExtrasParts(acceptedAnswers);
  const isCorrect =
    correct === given ||
    (question.type === 'FIB' &&
      given !== '' &&
      (extras.lenientLocale
        ? fibLenientAccepts(
            studentAnswer,
            [question.correctAnswer, ...(question.alternateAnswers ?? [])],
            extras,
            normalizeAnswerText
          )
        : [
            ...(question.alternateAnswers ?? []),
            ...extras.answers,
            ...extras.exact,
          ].some((a) => normalizeAnswerText(a) === given)));
  return {
    isCorrect,
    pointsEarned: isCorrect ? max : 0,
    pointsMax: max,
    state,
  };
}

export function questionScoring(question: GroupQuestion): QuestionScoring {
  if (question.type === 'free-response') return 'points';
  if (
    (question.type === 'MA' ||
      question.type === 'Matching' ||
      question.type === 'Ordering' ||
      question.type === 'Categorize' ||
      (question.type === 'FIB' &&
        (question.correctAnswer ?? '').includes(FIB_BLANK_SEP))) &&
    question.allowPartialCredit
  )
    return 'points';
  return 'binary';
}

function multiAnswerDistribution(
  gq: GroupQuestion,
  answerCounts: ReadonlyMap<string, number>
): AggregateChoiceRow[] {
  const picks = new Map<string, number>();
  for (const [answer, n] of answerCounts) {
    for (const part of new Set(multiAnswerParts(answer))) {
      picks.set(part, (picks.get(part) ?? 0) + n);
    }
  }
  const right = new Set(
    gq.correctAnswer !== null ? multiAnswerParts(gq.correctAnswer) : []
  );
  return gq.choices.map((label) => ({
    label,
    count: picks.get(label) ?? 0,
    isCorrect: right.has(label),
  }));
}

function pct(numerator: number, denominator: number): number {
  return Math.round((numerator / denominator) * 100);
}

function roundPoints(value: number): number {
  return Math.round(value * 100) / 100;
}

function classKey(r: CompletedResponse, sessionId: string): string {
  return (
    (typeof r.classPeriod === 'string' && r.classPeriod.length > 0
      ? r.classPeriod
      : null) ??
    (typeof r.classId === 'string' && r.classId.length > 0
      ? r.classId
      : null) ??
    sessionId
  );
}

interface QuestionAcc {
  served: number;
  answered: number;
  graded: number;
  correct: number;
  credit: number;
  pointsEarned: number;
  pointsPossible: number;
  choiceCounts: Map<string, number>;
}

interface TeacherAcc {
  teacherName: string;
  classKeys: Set<string>;
  studentCount: number;
  scoreSum: number;
  scoreCount: number;
}

export function buildAggregateTargetRows(
  questions: ReadonlyArray<{ id: string; targets: QuestionTargetSnapshot[] }>,
  stats: ReadonlyMap<string, { graded: number; credit: number }>,
  standards: boolean
): AggregateTargetRow[] {
  const groups = new Map<
    string,
    { target: QuestionTargetSnapshot; questionIds: Set<string> }
  >();
  const add = (target: QuestionTargetSnapshot, questionId: string) => {
    const current = groups.get(target.id);
    if (current) {
      current.questionIds.add(questionId);
      const incomingRich = target.label !== (target.code ?? target.id);
      const currentRich =
        current.target.label !== (current.target.code ?? current.target.id);
      if (incomingRich || !currentRich) current.target = target;
    } else {
      groups.set(target.id, {
        target,
        questionIds: new Set([questionId]),
      });
    }
  };
  for (const question of questions) {
    for (const target of question.targets) {
      if (target.kind === 'personal') continue;
      if (!standards) {
        add(target, question.id);
      } else if (target.kind === 'standard') {
        add(target, question.id);
        const parent = parentStandardTag(target);
        if (parent) add(parent, question.id);
      } else {
        for (const standardId of new Set(target.standardIds ?? [])) {
          const code = standardId.includes(':')
            ? standardId.slice(standardId.indexOf(':') + 1)
            : standardId;
          add(
            { id: standardId, kind: 'standard', code, label: code },
            question.id
          );
        }
      }
    }
  }
  const order = new Map(
    questions.map((question, index) => [question.id, index])
  );
  return Array.from(groups.values())
    .map(({ target, questionIds }) => {
      const ids = Array.from(questionIds).sort(
        (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)
      );
      const attempted = ids.reduce(
        (sum, id) => sum + (stats.get(id)?.graded ?? 0),
        0
      );
      const credit = ids.reduce(
        (sum, id) => sum + (stats.get(id)?.credit ?? 0),
        0
      );
      return {
        targetId: target.id,
        kind: target.kind,
        ...(target.code ? { code: target.code } : {}),
        label: target.label,
        questionIds: ids,
        attempted,
        correctPercent: attempted > 0 ? pct(credit, attempted) : 0,
        lowSample: attempted < 5,
      };
    })
    .sort((a, b) =>
      `${a.code ?? ''} ${a.label}`.localeCompare(
        `${b.code ?? ''} ${b.label}`,
        undefined,
        { numeric: true, sensitivity: 'base' }
      )
    );
}

export function computeAssessmentAggregate(
  input: ComputeInput
): AggregatePayload {
  const groupIds = input.groupQuestions.map((q) => q.id);
  const acc = new Map<string, QuestionAcc>();
  for (const q of input.groupQuestions) {
    acc.set(q.id, {
      served: 0,
      answered: 0,
      graded: 0,
      correct: 0,
      credit: 0,
      pointsEarned: 0,
      pointsPossible: 0,
      choiceCounts: new Map(),
    });
  }

  const questionById = new Map(input.groupQuestions.map((q) => [q.id, q]));
  const firstPartOf = (question: GroupQuestion): string =>
    input.groupQuestions.find((q) => q.partGroup === question.partGroup)?.id ??
    question.id;
  const teachers = new Map<string, TeacherAcc>();
  const sessionIds: string[] = [];
  let studentCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  const scores: number[] = [];
  let anyPositional = false;
  let anyMismatch = false;

  const linkedSessionCount = input.sessions.length;
  const publishedSessionCount = input.sessions.filter(
    (s) => s.scorePublishedAt != null
  ).length;

  for (const session of input.sessions) {
    const completed = session.responses;
    if (completed.length === 0) continue;
    sessionIds.push(session.id);

    const alignment = alignSessionQuestions(
      groupIds,
      publicQuestionIds(session.publicQuestions)
    );
    if (alignment.mode === 'positional') {
      anyPositional = true;
      if (alignment.countMismatch) anyMismatch = true;
    }

    let teacher = teachers.get(session.teacherUid);
    if (!teacher) {
      teacher = {
        teacherName: session.teacherName,
        classKeys: new Set(),
        studentCount: 0,
        scoreSum: 0,
        scoreCount: 0,
      };
      teachers.set(session.teacherUid, teacher);
    }

    const mappedGroupIds = new Set(alignment.map.values());
    const servedSeeds = publicCalcSeeds(session.publicQuestions);
    const unshown = unreachedQuestionIds(
      session.unshownQuestionIds ?? [],
      completed
    );
    for (const r of completed) {
      studentCount++;
      teacher.studentCount++;
      teacher.classKeys.add(classKey(r, session.id));

      const servedIds =
        r.servedQuestionIds && r.servedQuestionIds.length > 0
          ? r.servedQuestionIds
          : publicQuestionIds(session.publicQuestions);
      const answers = Array.isArray(r.answers) ? r.answers : [];
      const notChosen = notChosenIds(
        session.sections,
        answers,
        r.servedQuestionIds,
        r.countedChoices
      );
      const fullServed = new Set(servedIds.filter((id) => !notChosen.has(id)));
      const reached = new Set(
        answers
          .filter((a) => a?.unresponded !== 'abandoned')
          .map((a) => a?.questionId)
      );
      const servedSet = new Set(
        [...fullServed].filter((id) => !unshown.has(id) || reached.has(id))
      );
      for (const sessionQid of servedSet) {
        const groupQid = alignment.map.get(sessionQid);
        const q = groupQid ? acc.get(groupQid) : undefined;
        if (q) q.served++;
      }

      const representative = selectRepresentativeAnswers(
        input.kind === 'video-activity'
          ? answers.filter(
              (a, i) =>
                answers.findIndex((b) => b.questionId === a.questionId) === i
            )
          : answers
      );

      const groupRank = new Map(groupIds.map((id, i) => [id, i]));
      const keyed: GroupQuestion[] = [];
      let unmapped = false;
      const sessionQids = new Set([
        ...publicQuestionIds(session.publicQuestions),
        ...servedIds,
      ]);
      for (const sessionQid of sessionQids) {
        const groupQid = alignment.map.get(sessionQid);
        const question = groupQid ? questionById.get(groupQid) : undefined;
        if (question)
          keyed.push({
            ...question,
            id: sessionQid,
            ...(question.needsPartA &&
            !mappedGroupIds.has(firstPartOf(question))
              ? { needsPartA: undefined }
              : {}),
          });
        else if (fullServed.has(sessionQid)) unmapped = true;
      }
      keyed.sort(
        (a, b) =>
          (groupRank.get(alignment.map.get(a.id) ?? '') ?? 0) -
          (groupRank.get(alignment.map.get(b.id) ?? '') ?? 0)
      );
      const level =
        session.modifiedWording === false
          ? 0
          : servedLevelOf(r, session.overridesByStudentUid?.[r.studentUid]);
      const total = scoreResponseTotal({
        questions: keyed,
        answers:
          input.kind === 'video-activity'
            ? [...representative.values()]
            : answers,
        servedQuestionIds: r.servedQuestionIds,
        sections: session.sections,
        countedChoices: r.countedChoices,
        manualGrades: r.manualGrades,
        media: r.media,
        fibAnswersFor: (id) => servedFibAnswers(session, r.studentUid, id),
        paperAttested: r.paperAttested,
        paperWrittenQuestionIds: session.paperWrittenQuestionIds,
        extraPickScoring: session.extraPickScoring === true,
        prepare: (q) => {
          if (!q.calc) return q;
          const own = withCalcValues(
            {
              ...q,
              calc: calcForLevel(
                { ...q.calc, seed: servedSeeds.get(q.id) ?? q.calc.seed },
                level
              ),
            },
            r.responseKey,
            level > 0
          );
          return { ...q, calc: own.calc, calcValues: own.calcValues };
        },
      });
      const gradable =
        !unmapped &&
        !total.noKey &&
        !(total.awaiting && total.gradedMax === total.award) &&
        !(input.kind === 'video-activity' && servedSet.size === 0);
      const earned = total.earned;
      const max = total.gradedMax;
      const scoredGrades = new Map<string, LocalGrade>();
      for (const t of total.questions) {
        if (
          t.counted &&
          t.grade.state === 'scored' &&
          !t.grade.excused &&
          (t.answer || t.question.teacherScored)
        )
          scoredGrades.set(t.question.id, t.grade);
      }
      const blankZeros =
        input.kind === 'quiz'
          ? blankZeroGrades(
              total.questions.filter(
                (t) =>
                  !scoredGrades.has(t.question.id) &&
                  !unshown.has(t.question.id)
              ),
              {
                answers,
                notScored: notScoredIds(session.sections),
                excused: new Set(r.excusedQuestionIds ?? []),
                graded: new Set(Object.keys(r.manualGrades ?? {})),
              }
            )
          : new Map<string, LocalGrade>();
      const published = asFiniteNumber(r.score);
      const score =
        total.notScored || total.excused
          ? null
          : (published ??
            (gradable
              ? max > 0
                ? Math.round((earned / max) * 100)
                : 0
              : null));
      if (score !== null) {
        scoreSum += score;
        scoreCount++;
        scores.push(score);
        teacher.scoreSum += score;
        teacher.scoreCount++;
      }

      const seen = new Map(representative);
      for (const t of total.questions) {
        if (t.question.teacherScored && scoredGrades.has(t.question.id))
          seen.set(t.question.id, { questionId: t.question.id, answer: '' });
      }
      for (const [id, grade] of blankZeros) {
        seen.set(id, { questionId: id, answer: '' });
        scoredGrades.set(id, grade);
      }
      for (const [sessionQid, a] of seen) {
        if (notChosen.has(sessionQid)) continue;
        const groupQid = alignment.map.get(sessionQid);
        const q = groupQid ? acc.get(groupQid) : undefined;
        const question = groupQid ? questionById.get(groupQid) : undefined;
        if (!q || !question) continue;
        q.answered++;
        const local = scoredGrades.get(sessionQid);
        const isCorrect = local?.isCorrect;
        if (typeof isCorrect === 'boolean') {
          q.graded++;
          if (isCorrect) q.correct++;
          const usePoints =
            questionScoring(question) === 'points' &&
            local !== undefined &&
            local.pointsMax > 0;
          const earned = usePoints
            ? local.pointsEarned
            : isCorrect
              ? question.points
              : 0;
          const possible = usePoints ? local.pointsMax : question.points;
          q.pointsEarned += earned;
          q.pointsPossible += possible;
          q.credit += usePoints
            ? Math.min(1, Math.max(0, earned / possible))
            : isCorrect
              ? 1
              : 0;
        }
        const label = asString(a.answer);
        q.choiceCounts.set(label, (q.choiceCounts.get(label) ?? 0) + 1);
      }
    }
  }

  const perQuestion: AggregatePerQuestion[] = input.groupQuestions.map((gq) => {
    const q = acc.get(gq.id)!;
    const choiceDistribution: AggregateChoiceRow[] =
      gq.type === 'MC'
        ? gq.choices.map((label) => ({
            label,
            count: q.choiceCounts.get(label) ?? 0,
            isCorrect: gq.correctAnswer !== null && label === gq.correctAnswer,
          }))
        : gq.type === 'MA'
          ? multiAnswerDistribution(gq, q.choiceCounts)
          : [];
    const correctPercent = q.graded > 0 ? pct(q.credit, q.graded) : 0;
    return {
      questionId: gq.id,
      text: gq.text,
      scoring: questionScoring(gq),
      points: gq.points,
      answered: q.answered,
      graded: q.graded,
      correct: q.correct,
      pointsEarned: roundPoints(q.pointsEarned),
      pointsPossible: roundPoints(q.pointsPossible),
      servedCount: q.served,
      correctPercent,
      incorrectPercent: q.graded > 0 ? 100 - correctPercent : null,
      choiceDistribution,
    };
  });

  const perTarget = buildAggregateTargetRows(input.groupQuestions, acc, false);
  const perStandard = buildAggregateTargetRows(input.groupQuestions, acc, true);

  const perTeacher: AggregatePerTeacher[] = Array.from(teachers.entries())
    .map(([teacherUid, t]) => ({
      teacherUid,
      teacherName: t.teacherName,
      classCount: t.classKeys.size,
      averagePercent:
        t.scoreCount > 0 ? Math.round(t.scoreSum / t.scoreCount) : 0,
      studentCount: t.studentCount,
    }))
    .sort((a, b) => (a.teacherUid < b.teacherUid ? -1 : 1));

  const payload: AggregatePayload = {
    assessmentId: input.assessmentId,
    schemaVersion: AGGREGATE_SCHEMA_VERSION,
    title: input.title,
    kind: input.kind,
    teacherCount: teachers.size,
    studentCount,
    teamAveragePercent: scoreCount > 0 ? Math.round(scoreSum / scoreCount) : 0,
    scoredStudentCount: scoreCount,
    scoreDistribution: bucketScores(scores),
    sessionCount: sessionIds.length,
    linkedSessionCount,
    publishedSessionCount,
    computedFromSessionIds: sessionIds,
    alignment: anyPositional ? 'positional' : 'byId',
    perQuestion,
    perTarget,
    perStandard,
    contributorUids: perTeacher.map((t) => t.teacherUid),
    perTeacher,
  };
  const perDok = buildAggregateTargetRows(
    input.groupQuestions.map((q) => ({
      id: q.id,
      targets: q.dok
        ? [{ id: `dok:${q.dok}`, kind: 'plc' as const, label: `DOK ${q.dok}` }]
        : [],
    })),
    acc,
    false
  ).sort((a, b) => a.targetId.localeCompare(b.targetId));
  if (perDok.length > 0) payload.perDok = perDok;
  if (anyMismatch) payload.alignmentWarning = ALIGNMENT_WARNING;
  return payload;
}
