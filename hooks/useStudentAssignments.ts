import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  classCloseAt,
  studentDueAt,
} from '@/functions/src/shared/studentWindow';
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
  FlashcardAssignmentKind,
} from '@/types';
import { activeResultsOverride } from '@/utils/quizResultsVisibility';
import { hasPeriodAccess, studentPeriodKeys } from '@/utils/periodAccess';
import { deriveRunState } from '@/utils/sessionLifecycle';
import {
  resolveWorkKind,
  type WorkKind,
} from '@/functions/src/shared/gradebookCore';
import {
  DOC_ID_STRATEGY,
  readStudentResponseDoc,
} from '@/utils/studentResponseDoc';
import { useRowsWithOwnTimes } from '@/hooks/quizSession/useStudentTimeDocs';
import { readTurnInState } from '@/utils/studentTurnIn';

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
  compositeId: string;
  kind: SessionKind;
  sessionId: string;
  title: string;
  openHref: string;
  channel: AssignmentChannel;
  classIds: string[];
  createdAt?: number;
  endedAt?: number;
  gradingState: 'not-graded' | 'graded';
  /** When the teacher published results, if the session records it. */
  resultsAt?: number;
  individualTargeting?: boolean;
  openAt?: number;
  runOpenAt?: number | null;
  closeAt?: number;
  runCloseAt?: number | null;
  closeIsDueLock?: true;
  runCloseIsDueLock?: true;
  dueAt?: number;
  override?: StudentOverride;
  acceptingResponses?: boolean;
  publiclyShared?: boolean;
  latestShareCode?: string;
  flashcardKind?: FlashcardAssignmentKind;
  studentSubmit?: true;
  workKind: WorkKind;
  live?: boolean;
  held?: 'paused' | 'not-open';
  needsSchoolProfile?: true;
  outsideClasses?: true;
  periodGate?: PeriodAccessSessionFields & { periodKeys: string[] };
  attemptLimit?: number | null;
}

export type LoadState = 'loading' | 'ready';

type StatusFilter =
  | { field: 'status'; value: string }
  | { field: 'status'; valueIn: readonly string[] }
  | null;

export interface KindConfig {
  collectionName: string;
  dualQuery: boolean;
  classFilterShape: 'list' | 'single';
  activeFilter: StatusFilter;
  endedFilter: StatusFilter;
  endedOrderBy?: 'endedAt' | 'updatedAt';
  endedLimit: number;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  accent: string;
  titleFrom: (data: DocumentData) => string;
  hrefFrom: (sessionId: string, data: DocumentData) => string;
  gradingStateFrom: (data: DocumentData) => 'not-graded' | 'graded';
}

const warnedPublicationKeys = new Set<string>();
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
    gradingStateFrom: (data) =>
      data.kind === 'check' &&
      typeof data.scoreVisibility === 'string' &&
      data.scoreVisibility !== 'none'
        ? 'graded'
        : 'not-graded',
  },
  projects: {
    collectionName: 'project_runs',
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

const acceptingFlag = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

export const isClosedProjectRun = (
  a: Pick<AssignmentSummary, 'kind' | 'acceptingResponses'>
): boolean => a.kind === 'projects' && a.acceptingResponses === false;

export const isClosedUnsubmittableRun = (
  a: Pick<AssignmentSummary, 'kind' | 'acceptingResponses' | 'studentSubmit'>
): boolean => isClosedProjectRun(a) && a.studentSubmit !== true;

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
          studentOwnTimes: (record as PeriodAccessSessionFields)
            .studentOwnTimes,
          ownTimesTaken: (record as PeriodAccessSessionFields).ownTimesTaken,
          studentTimes: (record as PeriodAccessSessionFields).studentTimes,
          studentTimesHidden:
            kind === 'quiz' && record.studentTimesHidden === true
              ? true
              : undefined,
          absentUntil: (record as PeriodAccessSessionFields).absentUntil,
          periodKeys: studentPeriodKeys(record, [...studentClassIds]),
        }
      : undefined,
  };
}

export function withPointer(
  base: AssignmentSummary,
  pointer: Pick<
    StudentAssignmentPointer,
    'classId' | 'openAt' | 'closeAt' | 'dueAt' | 'override'
  >,
  studentClassIds: ReadonlySet<string>
): AssignmentSummary {
  const classIds =
    base.classIds.length === 0 && studentClassIds.has(pointer.classId)
      ? [pointer.classId]
      : base.classIds;
  return {
    ...base,
    classIds,
    openAt: pointer.openAt ?? base.openAt,
    ...(pointer.openAt == null ? {} : { runOpenAt: base.openAt ?? null }),
    closeAt: pointer.closeAt ?? base.closeAt,
    ...(pointer.closeAt == null
      ? {}
      : {
          runCloseAt: base.closeAt ?? null,
          runCloseIsDueLock: base.closeIsDueLock,
        }),
    closeIsDueLock: pointer.closeAt == null ? base.closeIsDueLock : undefined,
    dueAt: pointer.dueAt ?? base.dueAt,
    override: pointer.override,
  };
}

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

export function isViewOnlySession(
  kind: SessionKind,
  data: DocumentData
): boolean {
  if (kind === 'flashcards') return false;
  const field = kind === 'guided-learning' ? 'assignmentMode' : 'mode';
  return (data as Record<string, unknown>)[field] === 'view-only';
}

const CLASS_QUERY_CHUNK = 30;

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
  chunk: number;
  statusValues: readonly string[] | null;
}

const planKey = (p: SubscriptionPlan): string =>
  `${p.kind}:${p.channel}:${p.shape}:${p.statusValues?.join(',') ?? '_'}:${p.chunk}`;

interface UseStudentAssignmentsResult {
  loadState: LoadState;
  assignments: AssignmentSummary[];
  hasErrors: boolean;
  hasClassErrors: boolean;
  retry: () => void;
}

interface UseStudentAssignmentsArgs {
  classIds: readonly string[];
  studentUid?: string | null;
  pinLogin?: boolean;
  orgId?: string | null;
}

export function useStudentAssignments({
  classIds,
  studentUid: claimUid,
  pinLogin = false,
  orgId = null,
}: UseStudentAssignmentsArgs): UseStudentAssignmentsResult {
  const studentUid = pinLogin ? null : claimUid;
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
  const [keptSubmitted, setKeptSubmitted] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const classIdsKey = useMemo(
    () => classIds.slice().sort().join('|'),
    [classIds]
  );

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

  useEffect(() => {
    if (isAuthBypass || !studentUid) return;
    const items = collection(db, 'student_assignments', studentUid, 'items');
    let unsub: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const subscribe = (firstAttempt: number) => {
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
      let hadFetchError = false;
      await Promise.all(
        toFetch.map(async ([assignmentId, pointer]) => {
          const config = KIND_CONFIG[pointer.kind];
          try {
            const snap = await getDoc(
              doc(db, config.collectionName, pointer.sessionId)
            );
            if (!snap.exists()) {
              updates[assignmentId] = null;
              return;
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
        })
      );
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
    if (isAuthBypass) return;
    const ids = classIdsKey ? classIdsKey.split('|').filter(Boolean) : [];
    if (ids.length === 0) return;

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

    const studentClassIds = new Set(ids);

    const emit = (kind: SessionKind, channel: AssignmentChannel) => {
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
      const acceptStatus =
        plan.statusValues !== null && plan.statusValues.length > 1
          ? new Set(plan.statusValues)
          : null;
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

  const listed: AssignmentSummary[] = useMemo(() => {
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
        merged.set(`${kind}:${a.sessionId}`, a);
      }
    }

    for (const [assignmentId, pointer] of Object.entries(pointerItems)) {
      const rawKey = `${pointer.kind}:${pointer.sessionId}`;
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
      if (base === null || base === undefined) continue;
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

  const assignments = useRowsWithOwnTimes(listed, claimUid ?? null);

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
