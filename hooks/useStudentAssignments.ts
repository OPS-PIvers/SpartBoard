import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { classCloseAt, studentDueAt } from '@/utils/studentWindow';
import {
  collection,
  doc,
  getDoc,
  limit as firestoreLimit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentData,
  type Query,
  type QueryConstraint,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  ClipboardList,
  FolderKanban,
  Image as ImageIcon,
  Layers3,
  NotebookPen,
  PlayCircle,
  Puzzle,
  Sparkles,
} from 'lucide-react';
import { db, isAuthBypass } from '@/config/firebase';
import { reportStudentLoadIssue } from '@/utils/studentLoadIssue';
import { projectHref } from '@/components/student/project/projectRoute';
import { sessionRequiresSchoolProfile } from '@/utils/pageProtections';
import type {
  BaseSessionOptions,
  QuizResultsOverride,
  StudentAssignmentPointer,
  StudentOverride,
  PeriodAccessSessionFields,
} from '@/types';
import { activeResultsOverride } from '@/utils/quizResultsVisibility';
import { hasPeriodAccess, studentPeriodKeys } from '@/utils/periodAccess';
import { deriveRunState } from '@/utils/sessionLifecycle';
import {
  resolveWorkKind,
  type WorkKind,
} from '@/utils/gradebook/gradebookCore';
import {
  DOC_ID_STRATEGY,
  readStudentResponseDoc,
} from '@/utils/studentResponseDoc';
import { readTurnInState } from '@/utils/studentTurnIn';

/**
 * useStudentAssignments
 *
 * Owns every Firestore subscription that powers the student `/my-assignments`
 * page. Lifted out of the page component so the new sidebar+content shell
 * can share state across the Overview and per-class views without re-running
 * subscriptions on each tab switch.
 *
 * Subscribes to two channels per supported session kind:
 *   A. Active   — the existing flow ("status: active", or no status filter
 *                 for collections without one).
 *   B. Ended    — quiz / video-activity / mini-app / flashcards, filtered to
 *                 status === 'ended', ordered by endedAt desc, capped at 50
 *                 per shape so the Completed list bounds Firestore reads.
 *
 * Dual-query (classIds array + legacy classId field) is preserved for
 * quiz / video-activity / guided-learning / activity-wall. Mini-app and
 * flashcards are single-query kinds.
 *
 * This hook does not compute completion itself — it only delivers the row
 * plus its source channel so the page can resolve it client-side.
 *
 * Bounded growth: the limit(50) on the Ended channel caps reads. The
 * Completed list is therefore a "recent history" view, not a full archive
 * — surfacing roughly the last 50 ended sessions per kind per query shape.
 */

export type SessionKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'mini-app'
  | 'activity-wall'
  | 'flashcards'
  | 'projects'
  | 'writing';

export type AssignmentChannel = 'active' | 'ended';

export interface AssignmentSummary {
  /** `${kind}:${sessionId}` — stable React key across collections. */
  compositeId: string;
  kind: SessionKind;
  sessionId: string;
  title: string;
  /** Fully-qualified path the student can click to open the session. */
  openHref: string;
  /** Source channel — used by the page to partition Active vs Completed. */
  channel: AssignmentChannel;
  /** classIds this assignment targets, intersected with the student's claims. */
  classIds: string[];
  createdAt?: number;
  endedAt?: number;
  /**
   * Whether the teacher has published grades / made results visible to the
   * student. Drives the Completed-row status chip ("Not graded" vs "View
   * results"). For kinds without an explicit publish step, this stays
   * 'not-graded' — the student still sees their submission; the chip just
   * doesn't promise a score is waiting.
   */
  gradingState: 'not-graded' | 'graded';
  /** When the teacher published results, if the session records it. */
  resultsAt?: number;
  /** True when the session used per-student targeting (M17 spec §2a). */
  individualTargeting?: boolean;
  /** Window/due fields, session-level; pointer-fan-out values win when present (M17 C1). */
  openAt?: number;
  closeAt?: number;
  /** `closeAt` is the Manual due's class lock, which a Let in or Schedule pass lifts. */
  closeIsDueLock?: true;
  dueAt?: number;
  /** This student's accommodation override, from their own pointer doc (M17 C1). */
  override?: StudentOverride;
  /** Activity Wall: accepting new posts (P3-2). Projects: the run's `acceptingUpdates` (D42). */
  acceptingResponses?: boolean;
  /** Activity Wall only — true when a view-only gallery share exists (P3-2). */
  publiclyShared?: boolean;
  /** Activity Wall only — short-link code for the gallery share, if any (P3-2). */
  latestShareCode?: string;
  /** Flashcards only: whether the assignment collects a submission. */
  flashcardKind?: 'check' | 'study';
  /** Projects only: the run takes group submissions, read from the student's own group. */
  studentSubmit?: true;
  /** Work is turned in; a Resource is only there to study (the session field, else the kind default). */
  workKind: WorkKind;
  /** A teacher-paced quiz or video activity running now; the student joins it live. */
  live?: boolean;
  /** Quiz `status: 'paused'`: paused mid-run, or assigned and not started yet. It stays listed. */
  held?: 'paused' | 'not-open';
  /** Focus mode work stamped to open only in a school Chrome profile; the student's override can lift it. */
  needsSchoolProfile?: true;
  /** The run targets classes, none of them the student's: reached only by pointer, and the rules refuse it. */
  outsideClasses?: true;
  /** Per-period sessions: the gate fields plus this student's periods, for the card's lock. */
  periodGate?: PeriodAccessSessionFields & { periodKeys: string[] };
  /** Work the student can submit more than once: the cap, null when unlimited; absent for other work. */
  attemptLimit?: number | null;
}

export type LoadState = 'loading' | 'ready';

type StatusFilter =
  | { field: 'status'; value: string }
  | { field: 'status'; valueIn: readonly string[] }
  | null;

export interface KindConfig {
  collectionName: string;
  /** Run BOTH a list query (classIds array-contains-any) AND a single query (classId in). */
  dualQuery: boolean;
  /** When dualQuery is false, this picks which shape to issue. */
  classFilterShape: 'list' | 'single';
  /** Filter for the Active channel. */
  activeFilter: StatusFilter;
  /**
   * Filter for the Ended channel. When `null`, this kind has no status field
   * and the Active channel is the only subscription.
   */
  endedFilter: StatusFilter;
  /** Ordering field for the Ended channel (used with limit). */
  endedOrderBy?: 'endedAt' | 'updatedAt';
  /** Cap on Ended results per shape per kind. */
  endedLimit: number;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  /** Tailwind gradient for the card accent badge. */
  accent: string;
  titleFrom: (data: DocumentData) => string;
  hrefFrom: (sessionId: string, data: DocumentData) => string;
  /**
   * Derive whether grades / results have been published to the student from
   * the session document. Each kind decides its own publish signal — quiz
   * uses `scoreVisibility` + `scorePublishedAt`; other kinds default to
   * 'not-graded' until they grow an explicit publish step.
   */
  gradingStateFrom: (data: DocumentData) => 'not-graded' | 'graded';
}

/**
 * Shared publication-field parser for Quiz / GL `gradingStateFrom`.
 * Returns 'graded' iff `scoreVisibility` is a non-'none' string AND
 * `scorePublishedAt` is a number — matching the contract that
 * `publishAssignmentScores` writes both atomically.
 *
 * Malformed snapshots (wrong types) are warned at most once per
 * `kind:sessionVisibility:sessionPublishedAt` shape signature. Without
 * this throttle, a single bad doc would `console.warn` on every
 * snapshot delivery and drown out real errors — `gradingStateFrom` is
 * called per assignment per snapshot.
 */
const warnedPublicationKeys = new Set<string>();
/** A Manual due locks each class at the due; a class started late closes at its own end. */
export function dueLockClose(
  record: Record<string, unknown>,
  classIds: readonly string[]
): number | undefined {
  if (record.dueLocks !== true || typeof record.dueAt !== 'number')
    return undefined;
  const rows = record.periodAccess as
    | Record<string, { state?: unknown; closeAt?: unknown } | undefined>
    | undefined;
  let close = record.dueAt;
  for (const id of classIds) {
    const row = rows?.[id];
    if (row?.state !== 'open') continue;
    if (typeof row.closeAt !== 'number') return undefined;
    close = Math.max(close, row.closeAt);
  }
  return close;
}

/** @internal — exported only for the test harness. */
export function parsePublicationFields(
  kind: string,
  data: DocumentData
): 'not-graded' | 'graded' {
  if (!data || typeof data !== 'object') return 'not-graded';
  const visibility = (data as Record<string, unknown>).scoreVisibility;
  const publishedAt = (data as Record<string, unknown>).scorePublishedAt;
  if (
    (visibility !== undefined && typeof visibility !== 'string') ||
    (publishedAt !== undefined && typeof publishedAt !== 'number')
  ) {
    const key = `${kind}:${typeof visibility}:${typeof publishedAt}`;
    if (!warnedPublicationKeys.has(key)) {
      warnedPublicationKeys.add(key);
      console.warn(
        `[useStudentAssignments] malformed ${kind} publication fields`,
        { scoreVisibility: visibility, scorePublishedAt: publishedAt }
      );
    }
  }
  const isVisible = typeof visibility === 'string' && visibility !== 'none';
  const isPublished = typeof publishedAt === 'number';
  return isVisible && isPublished ? 'graded' : 'not-graded';
}

/** A quiz row's grading state once the student's own results override is applied. */
export function applyResultsOverride(
  classState: 'not-graded' | 'graded',
  override: QuizResultsOverride | null | undefined,
  now: number
): 'not-graded' | 'graded' {
  const active = activeResultsOverride(override, now);
  if (!active) return classState;
  return active.mode === 'shown' ? 'graded' : 'not-graded';
}

export const KIND_CONFIG: Record<SessionKind, KindConfig> = {
  quiz: {
    collectionName: 'quiz_sessions',
    dualQuery: true,
    classFilterShape: 'single',
    activeFilter: {
      field: 'status',
      valueIn: ['waiting', 'active', 'paused'],
    },
    endedFilter: { field: 'status', value: 'ended' },
    endedOrderBy: 'endedAt',
    endedLimit: 50,
    label: 'Quiz',
    icon: ClipboardList,
    accent: 'from-blue-500 to-indigo-600',
    titleFrom: (data) =>
      typeof data.quizTitle === 'string' && data.quizTitle.length > 0
        ? data.quizTitle
        : 'Untitled quiz',
    hrefFrom: (sessionId, data) => {
      const code =
        typeof data.code === 'string' && data.code.length > 0
          ? data.code
          : sessionId;
      return `/quiz?code=${encodeURIComponent(code)}`;
    },
    gradingStateFrom: (data) => parsePublicationFields('quiz', data),
  },
  'video-activity': {
    collectionName: 'video_activity_sessions',
    dualQuery: true,
    classFilterShape: 'single',
    activeFilter: { field: 'status', valueIn: ['waiting', 'active'] },
    endedFilter: { field: 'status', value: 'ended' },
    endedOrderBy: 'endedAt',
    endedLimit: 50,
    label: 'Video Activity',
    icon: PlayCircle,
    accent: 'from-rose-500 to-red-600',
    titleFrom: (data) => {
      if (
        typeof data.activityTitle === 'string' &&
        data.activityTitle.length > 0
      )
        return data.activityTitle;
      if (
        typeof data.assignmentName === 'string' &&
        data.assignmentName.length > 0
      )
        return data.assignmentName;
      return 'Video activity';
    },
    hrefFrom: (sessionId) => `/activity/${encodeURIComponent(sessionId)}`,
    gradingStateFrom: () => 'not-graded',
  },
  'guided-learning': {
    collectionName: 'guided_learning_sessions',
    dualQuery: true,
    classFilterShape: 'single',
    activeFilter: null, // No status field; existence = live.
    endedFilter: null, // No ended channel — partitioned by completion alone.
    endedLimit: 0,
    label: 'Guided Learning',
    icon: Sparkles,
    accent: 'from-emerald-500 to-teal-600',
    titleFrom: (data) =>
      typeof data.title === 'string' && data.title.length > 0
        ? data.title
        : 'Guided learning',
    hrefFrom: (sessionId) =>
      `/guided-learning/${encodeURIComponent(sessionId)}`,
    gradingStateFrom: (data) => parsePublicationFields('guided-learning', data),
  },
  'mini-app': {
    collectionName: 'mini_app_sessions',
    dualQuery: false,
    classFilterShape: 'list',
    activeFilter: { field: 'status', value: 'active' },
    endedFilter: { field: 'status', value: 'ended' },
    endedOrderBy: 'endedAt',
    endedLimit: 50,
    label: 'Mini App',
    icon: Puzzle,
    accent: 'from-violet-500 to-purple-600',
    titleFrom: (data) => {
      if (typeof data.appTitle === 'string' && data.appTitle.length > 0)
        return data.appTitle;
      if (
        typeof data.assignmentName === 'string' &&
        data.assignmentName.length > 0
      )
        return data.assignmentName;
      return 'Mini app';
    },
    hrefFrom: (sessionId) => `/miniapp/${encodeURIComponent(sessionId)}`,
    gradingStateFrom: (data) => parsePublicationFields('mini-app', data),
  },
  'activity-wall': {
    collectionName: 'activity_wall_sessions',
    dualQuery: true,
    classFilterShape: 'single', // inert: dualQuery already runs both shapes.
    activeFilter: null, // No status field on the session doc.
    endedFilter: null,
    endedLimit: 0,
    label: 'Activity Wall',
    icon: ImageIcon,
    accent: 'from-amber-500 to-orange-600',
    titleFrom: (data) =>
      typeof data.title === 'string' && data.title.length > 0
        ? data.title
        : 'Activity wall',
    hrefFrom: (sessionId) => `/activity-wall/${encodeURIComponent(sessionId)}`,
    gradingStateFrom: () => 'not-graded',
  },
  flashcards: {
    collectionName: 'flashcard_sessions',
    dualQuery: false,
    classFilterShape: 'list',
    activeFilter: { field: 'status', value: 'active' },
    endedFilter: { field: 'status', value: 'ended' },
    endedOrderBy: 'endedAt',
    endedLimit: 50,
    label: 'Flashcards',
    icon: Layers3,
    accent: 'from-rose-500 to-pink-600',
    titleFrom: (data) =>
      typeof data.title === 'string' && data.title.length > 0
        ? data.title
        : 'Flashcards',
    hrefFrom: (sessionId) => `/flashcards/a/${encodeURIComponent(sessionId)}`,
    // Older Checks publish 'score' or 'score-and-answers'; Publish scores writes Quiz's levels.
    gradingStateFrom: (data) =>
      data.kind === 'check' &&
      typeof data.scoreVisibility === 'string' &&
      data.scoreVisibility !== 'none'
        ? 'graded'
        : 'not-graded',
  },
  projects: {
    collectionName: 'project_runs',
    // The run doc carries `classIds` only — there is no single-class shape to
    // fall back to, so one array-contains-any query is the whole subscription.
    dualQuery: false,
    classFilterShape: 'list',
    activeFilter: null, // A run has no status field; closing it is a flag, not a state.
    endedFilter: null,
    endedLimit: 0,
    label: 'Project',
    icon: FolderKanban,
    accent: 'from-violet-500 to-purple-600',
    titleFrom: (data) =>
      typeof data.title === 'string' && data.title.length > 0
        ? data.title
        : 'Untitled project',
    hrefFrom: (runId) => projectHref(runId),
    // A2 — release is per group, on a sibling doc this query never reads, so
    // the run itself can never promise a score is waiting.
    gradingStateFrom: () => 'not-graded',
  },
  writing: {
    collectionName: 'writing_assignment_sessions',
    dualQuery: false,
    classFilterShape: 'list',
    activeFilter: { field: 'status', value: 'active' },
    endedFilter: { field: 'status', value: 'ended' },
    endedOrderBy: 'endedAt',
    endedLimit: 50,
    label: 'Writing',
    icon: NotebookPen,
    accent: 'from-teal-500 to-teal-600',
    titleFrom: (data) =>
      typeof data.title === 'string' && data.title.length > 0
        ? data.title
        : 'Untitled writing assignment',
    hrefFrom: (sessionId) => `/writing/${encodeURIComponent(sessionId)}`,
    // Returned feedback lives on each student's own response, not the session.
    gradingStateFrom: () => 'not-graded',
  },
};

export const SESSION_KINDS: readonly SessionKind[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'activity-wall',
  'flashcards',
  'projects',
  'writing',
];

// ---------------------------------------------------------------------------

const acceptingFlag = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

/** D42 — a project run the teacher closed belongs under Completed. */
export const isClosedProjectRun = (
  a: Pick<AssignmentSummary, 'kind' | 'acceptingResponses'>
): boolean => a.kind === 'projects' && a.acceptingResponses === false;

/** A closed run with no submissions counts as turned in; one that takes them waits for the group's own state. */
export const isClosedUnsubmittableRun = (
  a: Pick<AssignmentSummary, 'kind' | 'acceptingResponses' | 'studentSubmit'>
): boolean => isClosedProjectRun(a) && a.studentSubmit !== true;

/** Kinds whose rules refuse a student outside the run's classes; Flashcards and Writing admit pointer holders. */
const CLASS_GATED_KINDS: ReadonlySet<SessionKind> = new Set([
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'projects',
]);

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

/** Each kind's Focus mode options, read from where its session doc keeps them. */
function protectionOptionsOf(
  kind: SessionKind,
  record: Record<string, unknown>
): Pick<BaseSessionOptions, 'requireSchoolProfile' | 'tabWarningsEnabled'> {
  const o =
    kind === 'video-activity'
      ? asRecord(record.sessionOptions)
      : kind === 'flashcards'
        ? record.kind === 'check'
          ? asRecord(asRecord(record.rules).sessionOptions)
          : {}
        : kind === 'quiz' || kind === 'writing'
          ? record
          : {};
  return {
    requireSchoolProfile: o.requireSchoolProfile === true,
    ...(o.tabWarningsEnabled === false ? { tabWarningsEnabled: false } : {}),
  };
}

/**
 * Build an `AssignmentSummary` from a session doc. Hoisted to module scope
 * (rather than a closure inside the subscription effect) so the fan-out
 * hydration path (M17 C1) can build the same shape from a one-off `getDoc`.
 */
export function buildAssignmentSummary(
  kind: SessionKind,
  channel: AssignmentChannel,
  config: KindConfig,
  docId: string,
  data: DocumentData,
  studentClassIds: ReadonlySet<string>
): AssignmentSummary {
  const record = data as Record<string, unknown>;
  const createdAtRaw: unknown = record.createdAt;
  const endedAtRaw: unknown = record.endedAt;

  // Compute the intersection of session classIds with student claims so
  // multi-class assignments fan out under each matching class. Falls
  // back to the legacy single-class field when classIds is absent.
  const sessionClassIds: string[] = Array.isArray(record.classIds)
    ? (record.classIds as unknown[]).filter(
        (c): c is string => typeof c === 'string'
      )
    : [];
  const legacyClassId =
    typeof record.classId === 'string' ? record.classId : '';
  const candidates =
    sessionClassIds.length > 0
      ? sessionClassIds
      : legacyClassId
        ? [legacyClassId]
        : [];
  const intersected = candidates.filter((c) => studentClassIds.has(c));
  // D5b: a class narrowed to picked students reaches them only by pointer.
  const narrowed = Array.isArray(record.studentTargetClassIds)
    ? new Set(record.studentTargetClassIds as unknown[])
    : null;
  const narrowedForStudent =
    narrowed !== null &&
    intersected.length > 0 &&
    intersected.every((c) => narrowed.has(c));
  const classClose = classCloseAt(record);
  const lockClose =
    classClose == null ? dueLockClose(record, intersected) : undefined;

  return {
    compositeId: `${kind}:${docId}`,
    kind,
    sessionId: docId,
    title: config.titleFrom(data),
    openHref: config.hrefFrom(docId, data),
    channel,
    classIds: intersected,
    createdAt: typeof createdAtRaw === 'number' ? createdAtRaw : undefined,
    endedAt: typeof endedAtRaw === 'number' ? endedAtRaw : undefined,
    gradingState: config.gradingStateFrom(data),
    resultsAt:
      typeof record.scorePublishedAt === 'number'
        ? record.scorePublishedAt
        : undefined,
    individualTargeting:
      record.individualTargeting === true || narrowedForStudent
        ? true
        : undefined,
    openAt: typeof record.openAt === 'number' ? record.openAt : undefined,
    closeAt: classClose ?? lockClose,
    closeIsDueLock: lockClose !== undefined ? true : undefined,
    dueAt: studentDueAt(record, intersected) ?? undefined,
    acceptingResponses: acceptingFlag(
      kind === 'projects' ? record.acceptingUpdates : record.acceptingResponses
    ),
    publiclyShared:
      typeof record.publiclyShared === 'boolean'
        ? record.publiclyShared
        : undefined,
    latestShareCode:
      typeof record.latestShareCode === 'string'
        ? record.latestShareCode
        : undefined,
    flashcardKind:
      kind === 'flashcards' &&
      (record.kind === 'check' || record.kind === 'study')
        ? record.kind
        : undefined,
    studentSubmit:
      kind === 'projects' && record.studentSubmit === true ? true : undefined,
    workKind: kind === 'writing' ? 'work' : resolveWorkKind(kind, record),
    live: isLiveSession(kind, channel, record) ? true : undefined,
    held: heldState(kind, channel, record),
    needsSchoolProfile: sessionRequiresSchoolProfile(
      protectionOptionsOf(kind, record)
    )
      ? true
      : undefined,
    outsideClasses:
      CLASS_GATED_KINDS.has(kind) &&
      candidates.length > 0 &&
      intersected.length === 0
        ? true
        : undefined,
    attemptLimit: attemptLimitOf(kind, record),
    periodGate: hasPeriodAccess(record)
      ? {
          accessMode: (record as PeriodAccessSessionFields).accessMode,
          periodAccess: (record as PeriodAccessSessionFields).periodAccess,
          studentAccess: (record as PeriodAccessSessionFields).studentAccess,
          studentAccessFrom: (record as PeriodAccessSessionFields)
            .studentAccessFrom,
          absentUntil: (record as PeriodAccessSessionFields).absentUntil,
          periodKeys: studentPeriodKeys(record, [...studentClassIds]),
        }
      : undefined,
  };
}

/** M17 C1: the student's own pointer wins openAt/closeAt/dueAt/override over the session row. */
export function withPointer(
  base: AssignmentSummary,
  pointer: Pick<
    StudentAssignmentPointer,
    'classId' | 'openAt' | 'closeAt' | 'dueAt' | 'override'
  >,
  studentClassIds: ReadonlySet<string>
): AssignmentSummary {
  // A session with no class channel (paper) files under the pointer's class.
  const classIds =
    base.classIds.length === 0 && studentClassIds.has(pointer.classId)
      ? [pointer.classId]
      : base.classIds;
  return {
    ...base,
    classIds,
    openAt: pointer.openAt ?? base.openAt,
    closeAt: pointer.closeAt ?? base.closeAt,
    closeIsDueLock: pointer.closeAt == null ? base.closeIsDueLock : undefined,
    dueAt: pointer.dueAt ?? base.dueAt,
    override: pointer.override,
  };
}

/** The attempt cap a student retakes against, as each kind's join reads it; undefined when retakes don't apply. */
export function attemptLimitOf(
  kind: SessionKind,
  record: Record<string, unknown>
): number | null | undefined {
  const cap = (v: unknown): number | null =>
    typeof v === 'number' && v > 0 ? v : null;
  switch (kind) {
    case 'quiz':
      return record.sessionMode === 'student'
        ? cap(record.attemptLimit)
        : undefined;
    case 'video-activity': {
      const options = record.sessionOptions as
        Record<string, unknown> | undefined;
      return cap(options?.attemptLimit);
    }
    case 'flashcards': {
      if (record.kind !== 'check') return undefined;
      const rules = record.rules as Record<string, unknown> | undefined;
      // Older Checks without rules allow one attempt.
      return rules ? cap(rules.attemptLimit) : 1;
    }
    case 'mini-app':
      return record.resultsVersion === 2 &&
        record.submissionsEnabled === true &&
        record.mode !== 'view-only'
        ? cap(record.attemptLimit)
        : undefined;
    default:
      return undefined;
  }
}

function heldState(
  kind: SessionKind,
  channel: AssignmentChannel,
  record: Record<string, unknown>
): AssignmentSummary['held'] {
  if (kind !== 'quiz' || channel !== 'active') return undefined;
  const run = deriveRunState('quiz', {
    status: record.status,
    startedAt: typeof record.startedAt === 'number' ? record.startedAt : null,
    currentQuestionIndex:
      typeof record.currentQuestionIndex === 'number'
        ? record.currentQuestionIndex
        : undefined,
  });
  if (run?.phase !== 'paused') return undefined;
  return run.resumeTo === 'waiting' ? 'not-open' : 'paused';
}

const LIVE_QUIZ_MODES: ReadonlySet<unknown> = new Set([
  'teacher',
  'auto',
  'game',
]);

function isLiveSession(
  kind: SessionKind,
  channel: AssignmentChannel,
  record: Record<string, unknown>
): boolean {
  if (channel !== 'active' || record.status === 'ended') return false;
  if (record.status === 'paused') return false;
  if (kind === 'quiz') return LIVE_QUIZ_MODES.has(record.sessionMode);
  if (kind === 'video-activity') return record.sessionMode === 'teacher';
  return false;
}

/**
 * Best-effort active/ended classification for a directly-hydrated session
 * doc (M17 C1) — kinds without an ended-status concept always read active.
 */
export function channelForHydratedData(
  config: KindConfig,
  data: DocumentData
): AssignmentChannel {
  if (config.endedFilter === null) return 'active';
  const status = (data as Record<string, unknown>).status;
  if (typeof status !== 'string') return 'active';
  const filter = config.endedFilter;
  const matches =
    'valueIn' in filter
      ? filter.valueIn.includes(status)
      : status === filter.value;
  return matches ? 'ended' : 'active';
}

/** A view-only share is a link, not an assignment; GL keeps it on `assignmentMode`, flashcards have none. */
export function isViewOnlySession(
  kind: SessionKind,
  data: DocumentData
): boolean {
  if (kind === 'flashcards') return false;
  const field = kind === 'guided-learning' ? 'assignmentMode' : 'mode';
  return (data as Record<string, unknown>)[field] === 'view-only';
}

const CLASS_QUERY_CHUNK = 30;

/** A failed listener resubscribes after each delay in turn, then gives up until the student taps Try again. */
export const LISTENER_RETRY_DELAYS_MS: readonly number[] = [
  3_000, 10_000, 30_000, 90_000,
];

const errorCode = (err: unknown): string =>
  err && typeof err === 'object' && 'code' in err
    ? String((err as { code?: unknown }).code)
    : 'unknown';

interface SubscriptionPlan {
  kind: SessionKind;
  channel: AssignmentChannel;
  shape: 'list' | 'single';
  /** Index of the 30-class slice this plan queries (Firestore caps `in`/`array-contains-any` at 30). */
  chunk: number;
  /**
   * Status values this subscription accepts, or `null` when the kind has no
   * status filter. The planner expands multi-value filters into one plan per
   * status value, so in practice this is at most a single element here.
   *
   * Single-value filters apply `where('status', '==', value)` server-side,
   * which keeps reads bounded. A multi-value filter (e.g., quiz active =
   * `['waiting', 'active']`) CANNOT push all its statuses in one query: the
   * class filter already consumes the single allowed disjunctive clause
   * (`array-contains-any` for the list shape, `in` for the single shape), and
   * Firestore forbids a second `in`/`array-contains-any`. So rather than drop
   * the status filter server-side (which would stream the class's entire
   * session history, incl. the unbounded `ended` pile), the planner issues one
   * server-side-filtered listener per status value. `handleSnapshot` keeps a
   * defensive in-memory intersection for the (now normally unused)
   * multi-value case.
   *
   * The Ended channel only ever carries single-value filters, so its
   * server-side `orderBy(endedAt)` + `limit` cap is unaffected.
   */
  statusValues: readonly string[] | null;
}

const planKey = (p: SubscriptionPlan): string =>
  `${p.kind}:${p.channel}:${p.shape}:${p.statusValues?.join(',') ?? '_'}:${p.chunk}`;

interface UseStudentAssignmentsResult {
  loadState: LoadState;
  /** All assignments, deduped by `(kind, sessionId)`, sorted newest-first. */
  assignments: AssignmentSummary[];
  /**
   * True when at least one class-channel bucket OR the pointer/hydration
   * channel has errored. Drives the (non-blocking) PartialFailureBanner —
   * assignments already fetched still render underneath it.
   */
  hasErrors: boolean;
  /**
   * True only when a CLASS-channel bucket has errored (M17 C1 §F3). Drives
   * the full-screen "we couldn't load your assignments" gate — a pointer-
   * channel-only failure must not blank the page when class channels are
   * healthy; it degrades to the banner above instead.
   */
  hasClassErrors: boolean;
  retry: () => void;
}

interface UseStudentAssignmentsArgs {
  classIds: readonly string[];
  /**
   * The signed-in student's own uid (== `request.auth.uid` /
   * `StudentAuthContext.pseudonymUid`). Gates the `/student_assignments/{uid}/items`
   * fan-out listener (M17 C1); omit to keep today's class-channel-only behavior.
   */
  studentUid?: string | null;
  /** A pinLoginV1 token is scoped to one session, so it reads no pointers. */
  pinLogin?: boolean;
  /** The student's district claim; outside Orono, class queries filter on it (firestore.rules listDistrictOk). */
  orgId?: string | null;
}

export function useStudentAssignments({
  classIds,
  studentUid: claimUid,
  pinLogin = false,
  orgId = null,
}: UseStudentAssignmentsArgs): UseStudentAssignmentsResult {
  const studentUid = pinLogin ? null : claimUid;
  // Section ids repeat across districts; Orono, no-district and PIN tokens keep today's queries.
  const districtFilter = orgId && orgId !== 'orono' && !pinLogin ? orgId : null;
  const [byKindChannel, setByKindChannel] = useState<
    Record<string, AssignmentSummary[]>
  >({});
  const [loadState, setLoadState] = useState<LoadState>(() =>
    isAuthBypass ? 'ready' : 'loading'
  );
  const [erroredBuckets, setErroredBuckets] = useState<Set<string>>(
    () => new Set()
  );
  const [retryNonce, setRetryNonce] = useState(0);

  // M17 C1 — fan-out channel state. `pointerItems` mirrors the student's own
  // `/student_assignments/{uid}/items` collection; `hydratedSessions` caches
  // one-off `getDoc` results for pointers whose session isn't in any
  // class-channel bucket (`undefined` = not yet resolved, `null` = the
  // session doc is CONFIRMED missing and the pointer is dropped — a fetch
  // *error* is never cached here, see the hydration effect below). Session-
  // owned fields are frozen at whatever the first successful fetch returned
  // (hydrates via direct `getDoc`, not a listener) — any liveness upgrade is
  // the M17 E2 follow-up's concern, not this hook's.
  const [pointerItems, setPointerItems] = useState<
    Record<string, StudentAssignmentPointer>
  >({});
  const [pointerLoadState, setPointerLoadState] = useState<LoadState>(() =>
    isAuthBypass || !studentUid ? 'ready' : 'loading'
  );
  const [pointerErrored, setPointerErrored] = useState(false);
  const [hydratedSessions, setHydratedSessions] = useState<
    Record<string, AssignmentSummary | null>
  >({});
  // A class narrowed to picked students after this student turned in still shows them their work and results.
  const [keptSubmitted, setKeptSubmitted] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const classIdsKey = useMemo(
    () => classIds.slice().sort().join('|'),
    [classIds]
  );

  // Reset bucket / error / load state when the subscription identity
  // changes — a new claim set or a retry. We use the "adjusting state
  // while rendering" pattern (https://react.dev/reference/react/useState
  // #storing-information-from-previous-renders) so the resets don't
  // become synchronous setStates inside the effect body. Whether the
  // post-reset state is `ready` (empty/bypass) or `loading` (about to
  // subscribe) is decided here too.
  const [resetIdentity, setResetIdentity] = useState<string>(
    `${classIdsKey}#${retryNonce}`
  );
  const currentIdentity = `${classIdsKey}#${retryNonce}`;
  if (resetIdentity !== currentIdentity) {
    setResetIdentity(currentIdentity);
    setByKindChannel({});
    setErroredBuckets(new Set());
    setLoadState(
      isAuthBypass || classIdsKey.length === 0 ? 'ready' : 'loading'
    );
  }

  // Same render-time reset pattern for the pointer channel, keyed on its own
  // identity (studentUid + retry) so a uid change or manual retry re-fetches
  // pointers and re-runs hydration from a clean slate.
  const [resetPointerIdentity, setResetPointerIdentity] = useState<string>(
    `${studentUid ?? ''}#${retryNonce}`
  );
  const currentPointerIdentity = `${studentUid ?? ''}#${retryNonce}`;
  if (resetPointerIdentity !== currentPointerIdentity) {
    setResetPointerIdentity(currentPointerIdentity);
    setPointerItems({});
    setHydratedSessions({});
    setKeptSubmitted(new Set());
    setPointerErrored(false);
    setPointerLoadState(isAuthBypass || !studentUid ? 'ready' : 'loading');
  }

  // Fan-out listener: the student's own pointer docs (M17 C1). Gated purely
  // on `studentUid` — omitting it (or auth-bypass) keeps legacy behavior.
  useEffect(() => {
    if (isAuthBypass || !studentUid) return;
    const items = collection(db, 'student_assignments', studentUid, 'items');
    let unsub: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const subscribe = (firstAttempt: number) => {
      // A delivered snapshot restarts the retry count for this listener's next failure.
      let attempt = firstAttempt;
      unsub = onSnapshot(
        items,
        (snap) => {
          attempt = 0;
          const next: Record<string, StudentAssignmentPointer> = {};
          for (const d of snap.docs) {
            next[d.id] = d.data() as StudentAssignmentPointer;
          }
          setPointerItems(next);
          setPointerErrored(false);
          setPointerLoadState('ready');
        },
        (err) => {
          console.error('[useStudentAssignments] pointer snapshot failed', err);
          setPointerItems({});
          setPointerErrored(true);
          setPointerLoadState('ready');
          const delay = LISTENER_RETRY_DELAYS_MS[attempt];
          reportStudentLoadIssue({
            source: 'pointer',
            collection: 'student_assignments',
            code: errorCode(err),
            attempt,
            gaveUp: delay === undefined,
          });
          if (delay === undefined) return;
          retryTimer = setTimeout(() => {
            retryTimer = null;
            subscribe(attempt + 1);
          }, delay);
        }
      );
    };
    subscribe(0);
    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      unsub?.();
    };
  }, [studentUid, retryNonce]);

  const studentClassIdsSet = useMemo(
    () => new Set(classIdsKey ? classIdsKey.split('|').filter(Boolean) : []),
    [classIdsKey]
  );

  // Every session already known through a class-channel bucket, unfiltered
  // (includes individually-targeted docs) — the pointer merge below reuses
  // these instead of re-fetching when a session is already in hand.
  const rawByKindSession = useMemo(() => {
    const map = new Map<string, AssignmentSummary>();
    for (const kind of SESSION_KINDS) {
      for (const channel of ['active', 'ended'] as const) {
        const rows = byKindChannel[`${kind}:${channel}`] ?? [];
        for (const row of rows) map.set(`${kind}:${row.sessionId}`, row);
      }
    }
    return map;
  }, [byKindChannel]);

  // Hydration fetches survive effect re-runs; in-flight ids are tracked so a re-run never refetches them.
  const hydrationInFlightRef = useRef<{ identity: string; ids: Set<string> }>({
    identity: '',
    ids: new Set(),
  });
  const currentPointerIdentityRef = useRef(currentPointerIdentity);
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    currentPointerIdentityRef.current = currentPointerIdentity;
  }, [currentPointerIdentity]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Direct-hydration fallback: a pointer whose session isn't in any
  // class-channel bucket (ended-cap fallout, or GL's missing ended channel)
  // is fetched once via `getDoc`; a missing session doc drops the pointer.
  useEffect(() => {
    if (isAuthBypass) return;
    const identity = currentPointerIdentityRef.current;
    if (hydrationInFlightRef.current.identity !== identity) {
      hydrationInFlightRef.current = { identity, ids: new Set() };
    }
    const inFlight = hydrationInFlightRef.current.ids;
    const toFetch: Array<[string, StudentAssignmentPointer]> = [];
    for (const [assignmentId, pointer] of Object.entries(pointerItems)) {
      if (pointer.excluded) continue;
      const rawKey = `${pointer.kind}:${pointer.sessionId}`;
      if (rawByKindSession.has(rawKey)) continue;
      if (Object.prototype.hasOwnProperty.call(hydratedSessions, assignmentId))
        continue;
      if (inFlight.has(assignmentId)) continue;
      toFetch.push([assignmentId, pointer]);
    }
    if (toFetch.length === 0) return;
    for (const [assignmentId] of toFetch) inFlight.add(assignmentId);
    void (async () => {
      const updates: Record<string, AssignmentSummary | null> = {};
      // A transient getDoc rejection is NOT the same as a confirmed-missing
      // session (M17 C1 §F1): caching `null` on error would permanently hide
      // a valid assignment the next time this pointer is seen, with no way
      // to distinguish it from a real deletion. So a fetch error leaves the
      // assignmentId unresolved (retried whenever this effect's deps next
      // change, e.g. via the page's "Try again" retry) and only flips
      // `pointerErrored` so the existing partial-failure banner/retry path
      // surfaces it instead of silently dropping the row.
      let hadFetchError = false;
      for (const [assignmentId, pointer] of toFetch) {
        const config = KIND_CONFIG[pointer.kind];
        try {
          const snap = await getDoc(
            doc(db, config.collectionName, pointer.sessionId)
          );
          if (!snap.exists()) {
            updates[assignmentId] = null; // confirmed-missing — drop for real
            continue;
          }
          const data = snap.data();
          updates[assignmentId] = buildAssignmentSummary(
            pointer.kind,
            channelForHydratedData(config, data),
            config,
            pointer.sessionId,
            data,
            studentClassIdsSet
          );
        } catch (err) {
          console.error(
            '[useStudentAssignments] pointer session hydration failed',
            err
          );
          reportStudentLoadIssue({
            source: 'hydrate',
            collection: config.collectionName,
            code: errorCode(err),
            attempt: 0,
            gaveUp: false,
          });
          hadFetchError = true;
        }
      }
      for (const [assignmentId] of toFetch) inFlight.delete(assignmentId);
      if (
        mountedRef.current &&
        currentPointerIdentityRef.current === identity
      ) {
        if (Object.keys(updates).length > 0) {
          setHydratedSessions((prev) => ({ ...prev, ...updates }));
        }
        if (hadFetchError) setPointerErrored(true);
      }
    })();
  }, [pointerItems, rawByKindSession, hydratedSessions, studentClassIdsSet]);

  const keptCheckRef = useRef<{ identity: string; ids: Set<string> }>({
    identity: '',
    ids: new Set(),
  });
  useEffect(() => {
    // A skip lives on the pointer, so nothing is kept until pointers have loaded cleanly.
    if (
      isAuthBypass ||
      !studentUid ||
      pointerLoadState !== 'ready' ||
      pointerErrored
    )
      return;
    const identity = currentPointerIdentityRef.current;
    if (keptCheckRef.current.identity !== identity) {
      keptCheckRef.current = { identity, ids: new Set() };
    }
    const checked = keptCheckRef.current.ids;
    const pointed = new Set(
      Object.values(pointerItems).map((p) => `${p.kind}:${p.sessionId}`)
    );
    for (const [key, row] of rawByKindSession) {
      if (!row.individualTargeting || pointed.has(key) || checked.has(key))
        continue;
      if (DOC_ID_STRATEGY[row.kind] !== 'auth-uid') continue;
      checked.add(key);
      readStudentResponseDoc(row, studentUid)
        .then((data) => {
          if (
            !mountedRef.current ||
            currentPointerIdentityRef.current !== identity ||
            readTurnInState(row.kind, row.flashcardKind, data) !== 'turned-in'
          )
            return;
          setKeptSubmitted((prev) => new Set(prev).add(key));
        })
        .catch(() => {
          checked.delete(key);
        });
    }
  }, [
    rawByKindSession,
    pointerItems,
    pointerLoadState,
    pointerErrored,
    studentUid,
  ]);

  useEffect(() => {
    // Bypass mode renders the layout against an empty assignment list so the
    // page is exercisable in dev without a real Firestore backend. The
    // render-time reset above already left state in the correct shape;
    // the effect just skips the subscriptions.
    if (isAuthBypass) return;
    // Reconstitute the classIds list from the value-based key so the effect
    // can depend on `classIdsKey` alone (and not on `classIds` reference
    // identity, which would re-subscribe whenever the auth context emits a
    // fresh array even though the contents didn't change).
    const ids = classIdsKey ? classIdsKey.split('|').filter(Boolean) : [];
    if (ids.length === 0) return;

    // Plan every (kind, channel, shape, status) subscription up front. Active
    // channel always runs; Ended channel only for kinds that have a status
    // field. Dual-query kinds run BOTH list and single shapes. A multi-value
    // status filter (e.g., quiz active = waiting+active) fans out into one
    // listener per status value so each query filters status SERVER-SIDE,
    // keeping reads bounded — see the expansion below.
    const classIdChunks: string[][] = [];
    for (let i = 0; i < ids.length; i += CLASS_QUERY_CHUNK) {
      classIdChunks.push(ids.slice(i, i + CLASS_QUERY_CHUNK));
    }
    const subs: SubscriptionPlan[] = [];
    for (const kind of SESSION_KINDS) {
      const config = KIND_CONFIG[kind];
      const channels: AssignmentChannel[] = ['active'];
      if (config.endedFilter !== null) channels.push('ended');
      for (const channel of channels) {
        const filter =
          channel === 'active' ? config.activeFilter : config.endedFilter;
        // Expand a multi-value status filter into ONE plan per status value so
        // each query can filter status server-side (`where('status','==',v)`),
        // keeping reads bounded. A single status-less query (Firestore can't
        // `in`-filter status alongside the class disjunctive clause) would
        // stream every matching doc — including the unbounded pile of `ended`
        // sessions that accumulate over a term — and discard the non-matching
        // ones in memory: a read-cost regression on a school-district budget.
        const statusGroups: (readonly string[] | null)[] =
          filter === null
            ? [null]
            : 'valueIn' in filter
              ? filter.valueIn.map((v) => [v])
              : [[filter.value]];
        for (const statusValues of statusGroups) {
          for (let chunk = 0; chunk < classIdChunks.length; chunk++) {
            if (config.dualQuery) {
              subs.push({ kind, channel, shape: 'list', chunk, statusValues });
              subs.push({
                kind,
                channel,
                shape: 'single',
                chunk,
                statusValues,
              });
            } else {
              subs.push({
                kind,
                channel,
                shape: config.classFilterShape,
                chunk,
                statusValues,
              });
            }
          }
        }
      }
    }
    const totalSubscriptions = subs.length;

    const buckets = new Map<string, AssignmentSummary[]>();
    const settled = new Set<string>();

    // Local copy of the student's classIds for fast intersection.
    const studentClassIds = new Set(ids);

    const emit = (kind: SessionKind, channel: AssignmentChannel) => {
      // Merge across every shape bucket for this kind+channel. Dual-query
      // kinds produce two buckets per channel (list + single); the single
      // listener per shape now owns all of that shape's statuses.
      const prefix = `${kind}:${channel}:`;
      const merged = new Map<string, AssignmentSummary>();
      for (const [key, rows] of buckets) {
        if (key.startsWith(prefix)) {
          for (const a of rows) merged.set(a.sessionId, a);
        }
      }
      const channelKey = `${kind}:${channel}`;
      setByKindChannel((prev) => ({
        ...prev,
        [channelKey]: Array.from(merged.values()),
      }));
    };

    const markSettled = (key: string) => {
      settled.add(key);
      if (settled.size === totalSubscriptions) {
        setLoadState('ready');
      }
    };

    const buildQuery = (
      config: KindConfig,
      channel: AssignmentChannel,
      shape: 'list' | 'single',
      statusValues: readonly string[] | null,
      chunkIds: string[]
    ): Query<DocumentData> => {
      const col = collection(db, config.collectionName);
      const constraints: QueryConstraint[] = [
        ...(districtFilter ? [where('orgId', '==', districtFilter)] : []),
        shape === 'list'
          ? where('classIds', 'array-contains-any', chunkIds)
          : where('classId', 'in', chunkIds),
      ];
      // Push the status filter server-side as an `==` (it composes with the
      // class disjunctive clause), keeping reads bounded. The planner expands
      // multi-value filters into one single-value plan each, so `statusValues`
      // is at most one element here; the `> 1` branch in `handleSnapshot`
      // remains only as a defensive fallback.
      if (statusValues !== null && statusValues.length === 1) {
        constraints.push(where('status', '==', statusValues[0]));
      }
      if (channel === 'ended' && config.endedOrderBy) {
        constraints.push(orderBy(config.endedOrderBy, 'desc'));
        constraints.push(firestoreLimit(config.endedLimit));
      }
      return query(col, ...constraints);
    };

    const handleSnapshot = (
      plan: SubscriptionPlan,
      snap: QuerySnapshot<DocumentData>
    ) => {
      const config = KIND_CONFIG[plan.kind];
      const key = planKey(plan);
      // Defensive fallback: the planner expands multi-value status filters into
      // single-value plans (each filtered server-side), so this branch is
      // normally inert. If a multi-value plan is ever issued it still
      // intersects the accepted statuses in memory. `null` (no status field)
      // and single-value filters accept every returned doc — a no-op.
      const acceptStatus =
        plan.statusValues !== null && plan.statusValues.length > 1
          ? new Set(plan.statusValues)
          : null;
      // Read each doc's `data()` exactly once — Firestore lazily decodes the
      // payload on each call, so the filter+map version below would parse
      // every doc twice for large assignment lists.
      buckets.set(
        key,
        snap.docs.flatMap((d) => {
          const data = d.data();
          if (isViewOnlySession(plan.kind, data)) return [];
          if (acceptStatus !== null) {
            const status = (data as Record<string, unknown>).status;
            if (typeof status !== 'string' || !acceptStatus.has(status)) {
              return [];
            }
          }
          return [
            buildAssignmentSummary(
              plan.kind,
              plan.channel,
              config,
              d.id,
              data,
              studentClassIds
            ),
          ];
        })
      );
      emit(plan.kind, plan.channel);
      setErroredBuckets((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      markSettled(key);
    };

    const unsubs = new Map<string, () => void>();
    const retryTimers = new Set<ReturnType<typeof setTimeout>>();

    const handleError = (
      plan: SubscriptionPlan,
      attempt: number,
      err: unknown
    ) => {
      const code = errorCode(err);
      const message =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message)
          : '';
      console.error(
        `[useStudentAssignments] snapshot failed for ${KIND_CONFIG[plan.kind].collectionName} (${plan.channel}/${plan.shape}/${plan.statusValues?.join(',') ?? '_'}/chunk ${plan.chunk}) [${code}]:`,
        message
      );
      const key = planKey(plan);
      buckets.set(key, []);
      emit(plan.kind, plan.channel);
      setErroredBuckets((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      markSettled(key);
      const delay = LISTENER_RETRY_DELAYS_MS[attempt];
      reportStudentLoadIssue({
        source: 'class',
        collection: KIND_CONFIG[plan.kind].collectionName,
        channel: plan.channel,
        code,
        attempt,
        gaveUp: delay === undefined,
      });
      if (delay === undefined) return;
      const timer = setTimeout(() => {
        retryTimers.delete(timer);
        subscribePlan(plan, attempt + 1);
      }, delay);
      retryTimers.add(timer);
    };

    const subscribePlan = (plan: SubscriptionPlan, firstAttempt: number) => {
      // A delivered snapshot restarts the retry count for this listener's next failure.
      let attempt = firstAttempt;
      const config = KIND_CONFIG[plan.kind];
      const q = buildQuery(
        config,
        plan.channel,
        plan.shape,
        plan.statusValues,
        classIdChunks[plan.chunk]
      );
      unsubs.set(
        planKey(plan),
        onSnapshot(
          q,
          (snap) => {
            attempt = 0;
            handleSnapshot(plan, snap);
          },
          (err) => handleError(plan, attempt, err)
        )
      );
    };
    for (const plan of subs) subscribePlan(plan, 0);

    return () => {
      for (const t of retryTimers) clearTimeout(t);
      for (const u of unsubs.values()) u();
    };
  }, [classIdsKey, districtFilter, retryNonce]);

  const assignments: AssignmentSummary[] = useMemo(() => {
    // Dedupe by (kind, sessionId): a row may show up in both Active and
    // Ended during a brief status transition. Prefer the Ended copy
    // because it carries `endedAt` for sorting.
    //
    // M17 C1: individually-targeted sessions (`individualTargeting: true`)
    // are dropped from the class channel here — recomputed on every render,
    // so a flag that arrives after initial render removes an already-shown
    // row instead of leaving it stranded. Pointer fan-out below is what
    // brings the targeted student's own copy back.
    const merged = new Map<string, AssignmentSummary>();
    for (const kind of SESSION_KINDS) {
      const activeKey = `${kind}:active`;
      const endedKey = `${kind}:ended`;
      const active = byKindChannel[activeKey] ?? [];
      const ended = byKindChannel[endedKey] ?? [];
      for (const a of active) {
        if (
          a.individualTargeting &&
          (pointerErrored || !keptSubmitted.has(`${kind}:${a.sessionId}`))
        )
          continue;
        merged.set(`${kind}:${a.sessionId}`, a);
      }
      for (const a of ended) {
        if (
          a.individualTargeting &&
          (pointerErrored || !keptSubmitted.has(`${kind}:${a.sessionId}`))
        )
          continue;
        merged.set(`${kind}:${a.sessionId}`, a); // Ended overrides
      }
    }

    // M17 C1: pointer fan-out. Dedupe key is the shared assignment/session
    // UUID (`pointer.sessionId`, scoped by kind); pointer wins openAt/closeAt
    // /dueAt/override, session wins title/status/content (the spread base).
    for (const [assignmentId, pointer] of Object.entries(pointerItems)) {
      const rawKey = `${pointer.kind}:${pointer.sessionId}`;
      // Teacher skipped this student: hide the session the class channel served.
      if (pointer.excluded) {
        merged.delete(rawKey);
        continue;
      }
      const fromRaw = rawByKindSession.get(rawKey);
      const fromHydration = Object.prototype.hasOwnProperty.call(
        hydratedSessions,
        assignmentId
      )
        ? hydratedSessions[assignmentId]
        : undefined;
      const base = fromRaw ?? fromHydration;
      if (base === null || base === undefined) continue; // missing or not yet resolved
      merged.set(rawKey, withPointer(base, pointer, studentClassIdsSet));
    }

    const out = Array.from(merged.values());
    out.sort((a, b) => {
      const at = a.endedAt ?? a.createdAt ?? 0;
      const bt = b.endedAt ?? b.createdAt ?? 0;
      if (at !== bt) return bt - at;
      return a.title.localeCompare(b.title);
    });
    return out;
  }, [
    byKindChannel,
    keptSubmitted,
    pointerErrored,
    pointerItems,
    rawByKindSession,
    hydratedSessions,
    studentClassIdsSet,
  ]);

  const retry = useCallback(() => setRetryNonce((n) => n + 1), []);

  return {
    loadState:
      loadState === 'ready' && pointerLoadState === 'ready'
        ? 'ready'
        : 'loading',
    assignments,
    hasErrors: erroredBuckets.size > 0 || pointerErrored,
    hasClassErrors: erroredBuckets.size > 0,
    retry,
  };
}
