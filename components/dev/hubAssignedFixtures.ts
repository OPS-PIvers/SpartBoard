import type {
  ActivityWallAssignment,
  FlashcardAssignment,
  GuidedLearningAssignment,
  MiniAppAssignment,
  PeriodAccess,
  VideoActivityAssignment,
  WritingAssignmentRecord,
} from '@/types';
import type { UnifiedAssignmentSources } from '@/components/assignmentsHub/useUnifiedAssignments';
import {
  ASSIGNED_FIXTURES,
  ASSIGNED_ROSTERS,
  ASSIGNED_QUIZZES,
  loadAssignedQuiz,
  VA_ASSIGNED_FIXTURES,
  VA_ASSIGNED_QUESTIONS,
  VA_ASSIGNED_RESPONSES,
} from './assignedTabFixtures';

const now = Date.now();
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const noop = () => Promise.resolve();
const KEYS = ASSIGNED_ROSTERS.map((r) => r.id);

const access = (i: number, over: Partial<PeriodAccess>): PeriodAccess => ({
  state: 'closed',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: ASSIGNED_ROSTERS[i].name,
  rosterId: KEYS[i],
  ...over,
});

const common = {
  teacherUid: 'mock-user-id',
  createdAt: now - 2 * HOUR,
  updatedAt: now - 2 * HOUR,
  rosterIds: KEYS,
};

const va = [
  {
    ...common,
    id: 'va-volcano',
    activityId: 'a1',
    activityTitle: 'How Volcanoes Form',
    activityDriveFileId: 'd1',
    status: 'paused',
    rosterIds: [KEYS[1]],
  },
  ...VA_ASSIGNED_FIXTURES.filter((a) => a.id === 'osmosis').map((a) => ({
    ...a,
    id: 'va-osmosis',
  })),
] as unknown as VideoActivityAssignment[];

export const HUB_VA_FIXTURE = {
  responses: {
    'va-volcano': [],
    'va-osmosis': VA_ASSIGNED_RESPONSES.osmosis,
  },
  questions: { 'va-osmosis': VA_ASSIGNED_QUESTIONS.osmosis },
};

const gl = [
  {
    ...common,
    id: 'gl-cell',
    sessionId: 'gl-cell',
    setId: 's1',
    setTitle: 'Parts of a Plant Cell',
    status: 'active',
    periodAccess: Object.fromEntries(
      KEYS.map((k, i) => [
        k,
        access(i, i === 0 ? { state: 'open' } : { closedAt: now - DAY }),
      ])
    ),
  },
] as unknown as GuidedLearningAssignment[];

const miniApp = [
  {
    ...common,
    id: 'ma-sort',
    sessionId: 'ma-sort-session',
    appId: 'app1',
    appTitle: 'Rock Cycle Sort',
    status: 'active',
    createdAt: now - 3 * DAY,
    periodAccess: Object.fromEntries(KEYS.map((k, i) => [k, access(i, {})])),
    overridesBySourcedId: {
      [`classlink:${KEYS[0]}-sid1`]: { timeMultiplier: 2 },
      [`classlink:${KEYS[0]}-sid3`]: { modificationLevel: 2 },
    },
  },
] as unknown as MiniAppAssignment[];

const flashcards = [
  {
    ...common,
    id: 'fc-verbs',
    sessionId: 'fc-verbs',
    setId: 'set1',
    setTitle: 'Spanish Verbs',
    kind: 'study',
    status: 'active',
    rosterIds: [KEYS[2]],
  },
] as unknown as FlashcardAssignment[];

const writing = [
  {
    ...common,
    id: 'w-essay',
    sessionId: 'w-essay',
    itemId: 'i1',
    title: 'Argument Essay',
    status: 'ended',
    createdAt: now - 20 * DAY,
  },
] as unknown as WritingAssignmentRecord[];

const walls = [
  {
    id: 'aw-intro',
    teacherUid: 'mock-user-id',
    activityId: 'wall-intro',
    title: 'Introductions',
    wallMode: 'shared',
    sessionId: 'mock-user-id_wall-intro',
    status: 'active',
    createdAt: now - 2 * DAY,
    rosterIds: [],
    classIds: [],
    className: 'Period 1, Period 3',
  },
  {
    id: 'aw-goals-p2',
    teacherUid: 'mock-user-id',
    activityId: 'wall-goals',
    title: 'Cohort goals',
    wallMode: 'per-class',
    sessionId: 'mock-user-id_wall-goals__aw-goals-p2',
    status: 'active',
    createdAt: now - DAY,
    rosterIds: [],
    classIds: [],
    className: 'Period 2',
  },
] as unknown as ActivityWallAssignment[];

const listResult = <T>(assignments: T[]) => ({
  assignments,
  loading: false,
  error: null,
  pauseAssignment: noop,
  resumeAssignment: noop,
  deactivateAssignment: noop,
  reactivateAssignment: noop,
  reopenAssignment: noop,
  endAssignment: noop,
  archiveAssignment: noop,
  shareAssignmentWithPlc: noop,
  stopSharingAssignmentWithPlc: noop,
});

export const HUB_FIXTURE = {
  sources: {
    quiz: listResult(ASSIGNED_FIXTURES),
    videoActivity: listResult(va),
    guidedLearning: listResult(gl),
    miniApp: listResult(miniApp),
    flashcards: listResult(flashcards),
    writing: { records: writing, loading: false },
    activityWall: listResult(walls),
  } as unknown as UnifiedAssignmentSources,
  quizzes: ASSIGNED_QUIZZES,
  loadQuizData: (driveFileId: string) => {
    const meta = ASSIGNED_QUIZZES.find((q) => q.driveFileId === driveFileId);
    return meta
      ? loadAssignedQuiz(meta)
      : Promise.reject(new Error('No fixture quiz'));
  },
};
