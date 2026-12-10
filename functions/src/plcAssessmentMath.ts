// Pure math for the PLC pooled-assessment aggregate (docs/plans/shipped/PLC_ASSESSMENT_DATA.md §5.3).
// Local mirrors of the root `types.ts` shapes; functions cannot import across the repo root.

import { gradeVaPoints } from './videoActivityGrade';
import {
  calcAnswerAccepted,
  calcModifiedNeedsAnswer,
  parseCalcSpec,
  withCalcValues,
  type CalcSpec,
} from './quizCalculated';
import {
  calcForLevel,
  servedLevelOf,
  modifiedPartsFor,
} from './quizModificationLevels.gen';
import { notChosenIds, type ChooseSection } from './quizSectionsChosen';
import { scoreResponseTotal } from './quizResponseTotal';
import {
  fibExtrasParts,
  fibLenientAccepts,
  type FibExtras,
} from './quizFibMatch';

export const AGGREGATE_SCHEMA_VERSION = 9;

/** Lower bounds of the pooled score bands; mirrors `SCORE_DISTRIBUTION_BANDS` in utils/scoreColor.ts. */
export const SCORE_BAND_MINS = [90, 80, 60, 0] as const;

export interface AggregateScoreBand {
  min: number;
  max: number;
  count: number;
}

/** Pooled per-band student counts; never per-student rows. */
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
  /** Benchmark tags: the standard-level id (`set:std:code`) they roll up into. */
  parentId?: string;
  parentLabel?: string;
}

export interface GroupQuestion {
  id: string;
  text: string;
  type: string;
  points: number;
  /** MC option labels in canonical order (MA: right then wrong); empty for other types. */
  choices: string[];
  /** Known only when the synced group carries the answer key. */
  correctAnswer: string | null;
  /** FIB only: other accepted answers from the synced key. */
  alternateAnswers?: string[];
  /** Multi-blank FIB only: other accepted answers per blank. */
  blankAlternates?: { answers: string[] }[];
  allowPartialCredit: boolean;
  /** Rubric criterion ids on the synced question; empty when no rubric. */
  rubricCriterionIds: string[];
  /** Criterion ids of the modified-group rubric; a grade complete on either rubric is final. */
  modifiedRubricCriterionIds?: string[];
  /** Criterion ids of the Level 2 rubric, when it has its own. */
  level2RubricCriterionIds?: string[];
  /** Frozen tag snapshots used for target and standard rollups. */
  targets: QuestionTargetSnapshot[];
  /** Depth of Knowledge level 1-4 from the synced quiz or the assignment snapshot. */
  dok?: number;
  /** Random-number FIB: graded by formula from each student's own numbers. */
  calc?: CalcSpec;
  /** Set only on a copy graded for one student (`withCalcValues`). */
  calcValues?: Record<string, number>;
  /** Set on a copy graded for an assignment using the extra-pick choose-all rule. */
  extraPickScoring?: boolean;
  /** Video activity question: graded with the video rules (accent-insensitive, own choose-all credit). */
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
  /** Rubric criteria scored so far; a subset of the question's criteria is provisional. */
  scoredCriterionIds: string[];
  /** The teacher's score replaces the computed one on an auto-scored question (D6). */
  override?: true;
}

/** The `paperTranscript` grading trusts: a server-imported response, and on FIB a server-scanned answer. */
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

/** A scanned paper answer with no text yet (in transcription or kept as an image) waits for the teacher. */
export const paperAnswerOwed = (state: RawAnswer['paperTranscript']): boolean =>
  state === 'pending' || state === 'image';

export interface RawAnswer {
  questionId: string;
  answer: string;
  answeredAt?: number;
  /** Student-writable; the PLC aggregate never reads it. */
  isCorrect?: boolean;
  status?: 'draft' | 'submitted';
  unresponded?: unknown;
  takeIndex?: number;
  /** Set on handwritten paper answers; `blank` is a scanned empty box. */
  paperTranscript?: 'pending' | 'blank' | 'done' | 'image';
  /** Server-written scan id; students can't add it once a paper batch is stamped. */
  paperScanId?: string;
  /** Upload states only; a recording counts toward a choose-N section. */
  artifacts?: { uploadState?: string }[];
}

export interface CompletedResponse {
  studentUid: string;
  answers: RawAnswer[];
  score: number | null;
  servedQuestionIds?: string[];
  classPeriod?: string;
  classId?: string;
  /** Server-imported paper response, so its `paperTranscript` is trusted. */
  paperAttested?: boolean;
  /** Teacher manual grades by session question id (primary slot). */
  manualGrades?: Record<string, ManualGrade>;
  /** Teacher picks of which answers count, by choose-N section id. */
  countedChoices?: Record<string, string[]>;
  /** The response doc id; fixes the student's random numbers. */
  responseKey?: string;
  /** The modified level the server saved when the student started. */
  modificationLevel?: unknown;
}

export interface SessionInput {
  id: string;
  teacherUid: string;
  teacherName: string;
  publicQuestions: unknown[];
  /** Teacher-private assignment snapshot; carries tags even when students cannot see them. */
  questionSnapshot?: unknown[];
  /** Only `status === 'completed'` responses belong here. */
  responses: CompletedResponse[];
  /** False when the session's pace hides modified wording. */
  modifiedWording?: boolean;
  /** ms when the teacher published scores; null while unpublished. */
  scorePublishedAt: number | null;
  /** Assignment-doc FIB answer keys, `{ [questionId]: { [locale]: string[] } }`. */
  localizedFibAnswers?: Record<string, Record<string, string[]>>;
  /** Assignment-doc served locales graded with typo leniency. */
  lenientFibLocales?: string[];
  /** Assignment-doc per-student overrides; only the served `language` is used here. */
  overridesByStudentUid?: Record<
    string,
    { language?: string; modifiedQuestions?: boolean; modificationLevel?: 2 }
  >;
  /** Assignment-doc record of each student's override language, kept after the override is cleared. */
  servedLanguageByStudentUid?: Record<string, string>;
  /** The session's sections; a choose-N section leaves unchosen questions out. */
  sections?: ChooseSection[];
  /** Hybrid paper quiz: written questions answered on a printed sheet. */
  paperWrittenQuestionIds?: string[];
  /** The session uses the extra-pick choose-all rule. */
  extraPickScoring?: boolean;
}

/** Locale key for answers a teacher accepted in results; they count for every student. */
export const ANY_LOCALE = '*';

const cleanFibList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((a): a is string => typeof a === 'string' && a.trim() !== '')
    : [];

/** Mirrors utils/quizFibAnswers.ts fibAcceptedAnswers: served-locale key, teacher-accepted answers, leniency. */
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

/** Accepted FIB answers for the locale the TEACHER served, never a client-asserted one. */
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

/** `flashcard-check` aggregates come from plcFlashcardAggregate.ts, not computeAssessmentAggregate. */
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

/** `points`: partial credit is possible, so `correctPercent` is the average % of points. */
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
  /** Summed over graded answers; the ratio is the average % of points. */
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

/** The aggregate doc minus `ranAt`, which the writer stamps with `serverTimestamp()`. */
export interface AggregatePayload {
  assessmentId: string;
  schemaVersion: number;
  title: string;
  kind: AssessmentKind;
  teacherCount: number;
  studentCount: number;
  teamAveragePercent: number;
  /** Completed responses that carried a numeric score. */
  scoredStudentCount: number;
  /** Scored students pooled into percent bands (schema 6+). */
  scoreDistribution: AggregateScoreBand[];
  sessionCount: number;
  /** Every linked session, including ones with no completed responses. */
  linkedSessionCount: number;
  /** Linked sessions whose scores are published. */
  publishedSessionCount: number;
  computedFromSessionIds: string[];
  alignment: 'byId' | 'positional';
  alignmentWarning?: string;
  perQuestion: AggregatePerQuestion[];
  perTarget: AggregateTargetRow[];
  perStandard: AggregateTargetRow[];
  /** Mastery by DOK level; absent when no question has one. */
  perDok?: AggregateTargetRow[];
  /** Uids of teachers whose sessions contributed, sorted; no scores. */
  contributorUids: string[];
  /** Still written for older clients; current clients read `contributorUids`. */
  perTeacher: AggregatePerTeacher[];
}

export const ALIGNMENT_WARNING =
  'Some linked sessions had a different question count and were matched by position; per-question counts may be incomplete.';

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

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

/** Parent standard row for a benchmark tag; null when the tag carries no parent. */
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

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A full synced question carries its Level 2 version; its typed answer goes on the calc as a stored key would. */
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

/** Parse one session `publicQuestions[]` entry; the public payload carries no answer key. */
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
    targets: parseTargets(r.targets),
  };
}

export function publicQuestionIds(publicQuestions: unknown[]): string[] {
  return publicQuestions
    .map(parsePublicQuestion)
    .filter((q): q is GroupQuestion => q !== null)
    .map((q) => q.id);
}

/** Seed each served random-number question carried, by session question id. */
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

/**
 * Build the pooled question snapshot. Synced questions lead (and carry answer
 * keys), while resolved session-pool questions are appended so random bank
 * draws are represented. Teacher-private assignment snapshots supply frozen
 * tags even when the student-facing payload intentionally omits them.
 */
export function resolveGroupQuestions(
  synced: SyncedQuestions | null,
  publicQuestions: unknown[],
  questionSnapshot: unknown[] = [],
  assignmentKeys: unknown[] = [],
  kind: 'quiz' | 'video-activity' = 'quiz'
): GroupQuestion[] {
  const va = kind === 'video-activity';
  const questions = new Map<string, GroupQuestion>();
  if (synced && Array.isArray(synced.questions)) {
    for (const raw of synced.questions) {
      const parsed = parseSyncedQuestion(va ? vaQuestionRaw(raw) : raw);
      if (parsed) questions.set(parsed.id, parsed);
    }
  }
  for (const raw of publicQuestions) {
    const parsed = parsePublicQuestion(raw);
    if (!parsed) continue;
    const existing = questions.get(parsed.id);
    if (existing) {
      existing.targets = mergeTargets(existing.targets, parsed.targets);
    } else {
      questions.set(parsed.id, parsed);
    }
  }
  for (const raw of questionSnapshot) {
    const snapshot = parseQuestionTargetSnapshot(raw);
    if (!snapshot) continue;
    const question = questions.get(snapshot.id);
    if (question) {
      question.targets = mergeTargets(question.targets, snapshot.targets);
      if (snapshot.dok && !question.dok) question.dok = snapshot.dok;
    }
  }
  // A teacher-written assignment key stands in for a question the synced group does not key.
  for (const raw of assignmentKeys) {
    const keyed = parseSyncedQuestion(va ? vaQuestionRaw(raw) : raw);
    const question = keyed ? questions.get(keyed.id) : undefined;
    if (keyed && question && question.correctAnswer === null) {
      if (keyed.correctAnswer === null) continue;
      // The key doc carries no text or tags, so only its grading fields replace the public question's.
      questions.set(keyed.id, {
        ...question,
        points: keyed.points,
        choices: question.choices.length > 0 ? question.choices : keyed.choices,
        correctAnswer: keyed.correctAnswer,
        alternateAnswers: keyed.alternateAnswers,
        blankAlternates: keyed.blankAlternates,
        allowPartialCredit: keyed.allowPartialCredit,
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

/** A VA question's accepted spellings live in `acceptableVariants`; the quiz parser reads `alternateAnswers`. */
function vaQuestionRaw(raw: unknown): unknown {
  if (!isRecord(raw) || raw.alternateAnswers !== undefined) return raw;
  return Array.isArray(raw.acceptableVariants)
    ? { ...raw, alternateAnswers: raw.acceptableVariants }
    : raw;
}

export interface Alignment {
  mode: 'byId' | 'positional';
  /** session question id → group question id */
  map: Map<string, string>;
  countMismatch: boolean;
}

/** byId when every session id is a group id; otherwise positional (retroactively linked copies). */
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

/** One answer per question: highest `takeIndex` (absent = 0), earliest `answeredAt` on ties; drafts and unresponded entries dropped. */
export function selectRepresentativeAnswers(
  answers: RawAnswer[]
): Map<string, RawAnswer> {
  const eligible = answers.filter(
    (a) =>
      typeof a.questionId === 'string' &&
      a.questionId.length > 0 &&
      a.status !== 'draft' &&
      (a.unresponded === undefined || a.unresponded === null)
  );
  const sorted = [...eligible].sort((a, b) => {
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

export type LocalGradeState =
  'scored' | 'not-attempted' | 'awaiting-grade' | 'no-key';

export interface LocalGrade {
  isCorrect: boolean;
  pointsEarned: number;
  pointsMax: number;
  state: LocalGradeState;
}

// Mirrors hooks/useQuizSession.ts normalizeAnswer.
const normalizeAnswer = (s: string): string =>
  s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/ё/g, 'е');

/** Non-blank `|` parts of a choose-all key or answer. */
function multiAnswerParts(value: string): string[] {
  return (value ?? '').split('|').filter((s) => s.trim().length > 0);
}

/** Mirrors utils/quizMultiAnswer.ts scoreMultiAnswer: right% − wrong%, or the extra-pick rule; floored at 0. */
export function scoreMultiAnswerServer(
  correctAnswer: string,
  incorrectAnswers: readonly string[],
  studentAnswer: string,
  extraPicks = false
): { fraction: number; exact: boolean } {
  const right = new Set(multiAnswerParts(correctAnswer).map(normalizeAnswer));
  const wrongTotal = new Set(
    incorrectAnswers
      .map(normalizeAnswer)
      .filter((s) => s.length > 0 && !right.has(s))
  ).size;
  const given = new Set(
    (studentAnswer ?? '')
      .split('|')
      .filter((s) => s.length > 0)
      .map(normalizeAnswer)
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
    // Mirrors utils/quizMultiAnswer.ts extraPickFraction.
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

/** Longest student answer any grader reads; the rest of an over-long value is dropped before grading. */
export const MAX_ANSWER_CHARS = 100_000;

export function capAnswer(answer: string): string {
  return answer.length > MAX_ANSWER_CHARS
    ? answer.slice(0, MAX_ANSWER_CHARS)
    : answer;
}

/** Removes every `<...>` tag, nested ones included, in one linear pass; mirrors `hasSubmittedContent` in hooks/useQuizSession.ts. */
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

/** Joins per-blank values in a multi-blank key or answer; mirrors utils/quizFibBlanks.ts. */
export const FIB_BLANK_SEP = '\u001F';

/** Correct blanks in a multi-blank answer; mirrors `scoreFibBlanks` in utils/quizFibBlanks.ts. */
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
    const t = normalizeAnswer(raw);
    if (t === '') return;
    const keys = [main, ...(question.blankAlternates?.[i]?.answers ?? [])];
    const translated = blank(parts.answers, i);
    const exact = blank(parts.exact, i);
    const ok = parts.lenientLocale
      ? fibLenientAccepts(
          raw,
          keys,
          { ...parts, answers: translated, exact },
          normalizeAnswer
        )
      : [...keys, ...translated, ...exact].some(
          (a) => a.trim() !== '' && normalizeAnswer(a) === t
        );
    if (ok) correct++;
  });
  return { correct, total: mains.length };
}

/** Longest run of `given` items appearing in `correct` order; mirrors the client grader. */
function longestOrderedSubsequenceLength(
  correct: string[],
  given: string[]
): number {
  const correctNorm = correct.map(normalizeAnswer);
  const used = new Array<boolean>(correct.length).fill(false);
  const seq: number[] = [];
  for (const g of given) {
    const target = normalizeAnswer(g);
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

/** Server-side mirror of the client `gradeAnswer`; `manual` is the teacher's stored grade for written types. */
export function gradeGroupAnswer(
  question: GroupQuestion,
  studentAnswer: string,
  manual: ManualGrade | undefined,
  /** FIB only: translated accepted answers for the locale served to this student. */
  acceptedAnswers?: FibExtras,
  /** Paper answers only: the public `paperTranscript`, passed only for a `paperAttested` response. */
  paperTranscript?: RawAnswer['paperTranscript']
): LocalGrade {
  const max = question.points;
  // A teacher override replaces the computed score on an auto-scored question (D6).
  if (manual?.override === true && question.type !== 'free-response') {
    const awarded = Math.min(max, Math.max(0, manual.pointsAwarded));
    return {
      isCorrect: awarded === max && max > 0,
      pointsEarned: awarded,
      pointsMax: max,
      state: 'scored',
    };
  }
  const attempted = hasSubmittedContent(studentAnswer);
  // Paper fill-in-the-blank not read yet: owed a grade until the teacher's mark.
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
        state: attempted ? 'awaiting-grade' : 'not-attempted',
      };
    }
    const awarded = Math.min(max, Math.max(0, manual.pointsAwarded));
    // A rubric saved one criterion at a time stays provisional until every criterion is scored.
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
  // Random numbers: graded from this student's own numbers; a copy without them can't be graded.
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
  const correct = normalizeAnswer(question.correctAnswer);
  const given = normalizeAnswer(studentAnswer);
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
      multiAnswerParts(question.correctAnswer).map(normalizeAnswer)
    );
    const score = scoreMultiAnswerServer(
      question.correctAnswer,
      question.choices.filter((c) => !right.has(normalizeAnswer(c))),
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
  if (question.type === 'Matching') {
    const splitPair = (p: string): [string, string] => {
      const sep = p.indexOf(':');
      return sep < 0 ? [p, ''] : [p.slice(0, sep), p.slice(sep + 1)];
    };
    const correctMap = new Map<string, string>();
    for (const p of correct.split('|').map(normalizeAnswer)) {
      const [left, right] = splitPair(p);
      correctMap.set(left, right);
    }
    const seenLefts = new Set<string>();
    let matched = 0;
    for (const p of given.split('|').map(normalizeAnswer)) {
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
    const lis = longestOrderedSubsequenceLength(
      correctItems,
      studentAnswer.split('|')
    );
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
            normalizeAnswer
          )
        : [
            ...(question.alternateAnswers ?? []),
            ...extras.answers,
            ...extras.exact,
          ].some((a) => normalizeAnswer(a) === given)));
  return {
    isCorrect,
    pointsEarned: isCorrect ? max : 0,
    pointsMax: max,
    state,
  };
}

/** Written answers and partial-credit MA/Matching/Ordering report points; the rest stay right/wrong. */
export function questionScoring(question: GroupQuestion): QuestionScoring {
  if (question.type === 'free-response') return 'points';
  if (
    (question.type === 'MA' ||
      question.type === 'Matching' ||
      question.type === 'Ordering' ||
      (question.type === 'FIB' &&
        (question.correctAnswer ?? '').includes(FIB_BLANK_SEP))) &&
    question.allowPartialCredit
  )
    return 'points';
  return 'binary';
}

/** Per option: how many students picked it, from their `|`-joined answers. */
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
  /** Full credit counts 1, partial credit its fraction of the question's points. */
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

/** Per-target (or, with `standards`, per-standard) rows; personal targets never cross into a PLC aggregate. */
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
      // Personal targets live in a teacher-private document. They may be
      // useful in that teacher's results, but must not cross the PLC
      // aggregate boundary through either their label or linked standards.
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

/** Deterministic, anonymized rollup: counts and averages only, never a student name or free-text answer. */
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

    const servedSeeds = publicCalcSeeds(session.publicQuestions);
    for (const r of completed) {
      studentCount++;
      teacher.studentCount++;
      teacher.classKeys.add(classKey(r, session.id));

      const servedIds =
        r.servedQuestionIds && r.servedQuestionIds.length > 0
          ? r.servedQuestionIds
          : publicQuestionIds(session.publicQuestions);
      const answers = Array.isArray(r.answers) ? r.answers : [];
      // Questions left out of a choose-N section are neither served nor scored.
      const notChosen = notChosenIds(
        session.sections,
        answers,
        r.servedQuestionIds,
        r.countedChoices
      );
      const servedSet = new Set(servedIds.filter((id) => !notChosen.has(id)));
      for (const sessionQid of servedSet) {
        const groupQid = alignment.map.get(sessionQid);
        const q = groupQid ? acc.get(groupQid) : undefined;
        if (q) q.served++;
      }

      // A VA's graded answer is its first entry by list position, never a student-ordered duplicate.
      const representative = selectRepresentativeAnswers(
        input.kind === 'video-activity'
          ? answers.filter(
              (a, i) =>
                answers.findIndex((b) => b.questionId === a.questionId) === i
            )
          : answers
      );

      // Grade locally from the answer key so unpublished sessions still score;
      // any served question without a key blocks the score.
      const keyed: GroupQuestion[] = [];
      let unmapped = false;
      for (const sessionQid of servedSet) {
        const groupQid = alignment.map.get(sessionQid);
        const question = groupQid ? questionById.get(groupQid) : undefined;
        if (question) keyed.push({ ...question, id: sessionQid });
        else unmapped = true;
      }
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
        fibAnswersFor: (id) => servedFibAnswers(session, r.studentUid, id),
        paperAttested: r.paperAttested,
        paperWrittenQuestionIds: session.paperWrittenQuestionIds,
        extraPickScoring: session.extraPickScoring === true,
        // Numbers come from the question id the student was served.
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
      // An ungraded answer leaves earned and possible until graded; nothing graded yet sits out.
      const gradable =
        !unmapped &&
        !total.noKey &&
        !(total.awaiting && total.gradedMax === 0) &&
        !(input.kind === 'video-activity' && servedSet.size === 0);
      const earned = total.earned;
      const max = total.gradedMax;
      const scoredGrades = new Map<string, LocalGrade>();
      for (const t of total.questions) {
        if (t.counted && t.grade.state === 'scored' && t.answer)
          scoredGrades.set(t.question.id, t.grade);
      }
      const published = asFiniteNumber(r.score);
      const score =
        published ??
        (gradable ? (max > 0 ? Math.round((earned / max) * 100) : 0) : null);
      if (score !== null) {
        scoreSum += score;
        scoreCount++;
        scores.push(score);
        teacher.scoreSum += score;
        teacher.scoreCount++;
      }

      for (const [sessionQid, a] of representative) {
        if (notChosen.has(sessionQid)) continue;
        const groupQid = alignment.map.get(sessionQid);
        const q = groupQid ? acc.get(groupQid) : undefined;
        const question = groupQid ? questionById.get(groupQid) : undefined;
        if (!q || !question) continue;
        q.answered++;
        const local = scoredGrades.get(sessionQid);
        // Student-writable `isCorrect` flags are never read; only the server-side grade counts.
        const isCorrect = local?.isCorrect;
        if (typeof isCorrect === 'boolean') {
          q.graded++;
          if (isCorrect) q.correct++;
          // Points questions prefer the local partial credit over the published flag.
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
      // Kept as the complement so older clients still render a sensible row.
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
