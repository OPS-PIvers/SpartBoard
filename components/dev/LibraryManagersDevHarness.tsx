// Real library managers on fixture data at /library-managers-dev (dev and auth-bypass builds only), for layout checks.

import { AuthContext } from '@/context/AuthContextValue';
import { AssignmentPageViews } from '@/components/common/library/assigned/AssignmentPageViews';
import { BellReminderCard } from '@/components/common/library/assigned/BellReminderCard';
import type {
  BellCard,
  BellEntry,
} from '@/components/common/library/assigned/bellReminder';
import { MakeUpDialog } from '@/components/common/library/assigned/MakeUpDialog';
import type { MakeUpStudent } from '@/components/common/library/assigned/useMakeUpStudents';
import { useAuth } from '@/context/useAuth';
import React, { useContext, useMemo, useState } from 'react';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import { ToastContainer } from '@/components/common/ToastContainer';
import type { GlobalFeature, Toast } from '@/types';
import { DialogProvider } from '@/context/DialogContext';
import { DialogContainer } from '@/components/common/DialogContainer';
import { AuthProvider } from '@/context/AuthContext';
import { useFixtureFolders } from './libraryFixtureFolders';
import { QuizManager } from '@/components/widgets/QuizWidget/components/QuizManager';
import { QuizExportModal } from '@/components/widgets/QuizWidget/components/QuizExportModal';
import { QUIZ_EXPORT_FIXTURE } from './quizExportFixture';
import type { QuizManagerTab } from '@/components/widgets/QuizWidget/components/QuizManager';
import {
  ReopenStudentsDialog,
  type ReopenStudentOption,
} from '@/components/widgets/QuizWidget/components/ReopenStudentsDialog';
import { QuizPreview } from '@/components/widgets/QuizWidget/components/QuizPreview';
import { AssignedResponsesFixture } from '@/components/widgets/QuizWidget/components/assignedResponsesFixture';
import { AssignmentsHubModal } from '@/components/assignmentsHub/AssignmentsHubModal';
import { UnifiedAssignmentsFixture } from '@/components/assignmentsHub/useUnifiedAssignments';
import { HUB_FIXTURE } from './hubAssignedFixtures';
import {
  ASSIGNED_FIXTURES,
  ASSIGNED_QUIZZES,
  ASSIGNED_RESPONSES,
  ASSIGNED_ROSTERS,
  HELD_NAMES,
  HELD_REF_KEYS,
  loadAssignedQuiz,
  VA_ASSIGNED_FIXTURES,
  VA_ASSIGNED_QUESTIONS,
  VA_ASSIGNED_RESPONSES,
} from './assignedTabFixtures';
import { RunAssignedResponsesFixture } from '@/components/common/library/assigned/runAssignedFixture';
import { AssignedHeldDialog } from '@/components/common/library/assigned/HeldStudents';
import {
  HeldNamesFixture,
  HeldRefKeysFixture,
} from '@/components/common/library/assigned/heldStudentsData';
import { heldStudents } from '@/utils/assignedStatus';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import {
  GL_ASSIGNED,
  MA_ASSIGNED,
  NOOP_RUN_LIFECYCLE,
  RUN_ASSIGNED_RESPONSES,
} from './runAssignedFixtures';
import type { BankSource } from '@/utils/questionBankRecords';
import type { Plc, QuizData } from '@/types';
import { VideoActivityManager } from '@/components/widgets/VideoActivityWidget/components/VideoActivityManager';
import { VaAssignedFixture } from '@/components/widgets/VideoActivityWidget/components/vaAssignedFixture';
import { videoActivityLifecycle } from '@/components/widgets/VideoActivityWidget/videoActivityLifecycle';
import { GuidedLearningManager } from '@/components/widgets/GuidedLearning/components/GuidedLearningManager';
import { AssignmentClassesModal } from '@/components/common/library/AssignmentClassesModal';
import { MiniAppManager } from '@/components/widgets/MiniApp/components/MiniAppManager';
import { MiniAppSubmissionsMonitor } from '@/components/widgets/MiniApp/components/MiniAppSubmissionsMonitor';
import type { PeriodAccessActions } from '@/hooks/usePeriodAccess';
import { FlashcardLibrary } from '@/components/widgets/Flashcards/FlashcardLibrary';
import { WritingAssignedTab } from '@/components/widgets/Writing/components/WritingAssignedTab';
import { WritingAssignedFixture } from '@/components/widgets/Writing/components/writingAssignedFixture';
import { LibraryShell } from '@/components/common/library';
import {
  FLASHCARD_ASSIGNED_FIXTURES,
  FLASHCARD_ASSIGNED_RESPONSES,
  WRITING_ASSIGNED_COUNTS,
  WRITING_ASSIGNED_FIXTURES,
  WRITING_ASSIGNED_GRADING,
} from './assignedKindFixtures';
import { FlashcardAssignmentSettingsModal } from '@/components/widgets/Flashcards/FlashcardAssignmentSettingsModal';
import { WallLibraryModal } from '@/components/widgets/ActivityWall/WallLibraryModal';
import { ActivityWallManager } from '@/components/widgets/ActivityWall/ActivityWallManager';
import type { LibraryTab } from '@/components/common/library/types';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import type {
  ActivityWallLibraryEntry,
  ClassRoster,
  FlashcardAssignment,
  FlashcardSet,
  GuidedLearningAssignment,
  GuidedLearningSetMetadata,
  MiniAppAssignment,
  MiniAppItem,
  MiniAppSession,
  PeriodAccess,
  QuestionBankMetadata,
  QuizAssignment,
  QuizConfig,
  QuizMetadata,
  VideoActivityAssignment,
  VideoActivityMetadata,
  VideoActivitySessionSettings,
  WidgetData,
} from '@/types';

const COUNT = 24;
const NOW = Date.UTC(2026, 8, 29);
const noop = (): void => undefined;
const asyncNoop = (): Promise<void> => Promise.resolve();
const bulkNoop = (): Promise<number> => Promise.resolve(0);
const range = <T,>(make: (i: number) => T): T[] =>
  Array.from({ length: COUNT }, (_, i) => make(i));

const QUIZZES: QuizMetadata[] = range((i) => ({
  id: `quiz-${i}`,
  title: `Unit ${i + 1} checkpoint`,
  driveFileId: `drive-quiz-${i}`,
  questionCount: 10 + i,
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

// Worst-case class names from the SIS: one, five sharing a prefix, five unrelated.
const SIS_CLASSES: string[][] = [
  ['Sample - Mock Period 1'],
  [
    'MS Science 8 - Ivers - Period 1 (2026-27 S1)',
    'MS Science 8 - Ivers - Period 2 (2026-27 S1)',
    'MS Science 8 - Ivers - Period 4 (2026-27 S1)',
    'MS Science 8 - Ivers - Period 5 (2026-27 S1)',
    'MS Science 8 - Ivers - Period 6 (2026-27 S1)',
  ],
  [
    'Grade 8 Science - Section 01 - Fall',
    'Honors Physical Science 9 - Section 03',
    'Earth and Space Science - Section 02',
    'STEM Exploration Lab - Section 05',
    'Advisory / Homeroom 8B',
  ],
  [],
];

const QUIZ_ASSIGNMENTS: QuizAssignment[] = range((i) => ({
  id: `qa-${i}`,
  quizId: `quiz-${i}`,
  quizTitle: `Unit ${i + 1} checkpoint`,
  quizDriveFileId: `drive-quiz-${i}`,
  periodNames: SIS_CLASSES[i % 4],
  teacherUid: 'mock-user-id',
  code: `AB${String(i).padStart(3, '0')}`,
  sessionMode: 'student',
  sessionOptions: {},
  status: i % 2 === 0 ? 'active' : 'inactive',
  periodAccess: {
    'cl-1': {
      state: 'closed',
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: true,
      label: 'Period 3',
    },
  },
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const REOPEN_STUDENTS: ReopenStudentOption[] = [
  {
    key: 's1',
    name: 'Hernandez-Whitfield, Maria',
    className: 'Period 3',
    status: 'not-started',
  },
  { key: 's2', name: 'Li, Bo', className: 'Period 3', status: 'absent' },
  {
    key: 's3',
    name: 'Okafor, Chidinma',
    className: 'Period 5',
    status: 'in-progress',
  },
  {
    key: 's4',
    name: 'Anders, Kai',
    className: 'Period 3',
    status: 'turned-in',
  },
  {
    key: 's5',
    name: 'Brooks, Ella',
    className: 'Period 5',
    status: 'turned-in',
  },
  {
    key: 's6',
    name: 'Castillo, Mateo',
    className: 'Period 3',
    status: 'turned-in',
  },
  {
    key: 's7',
    name: 'Dunn, Avery',
    className: 'Period 5',
    status: 'turned-in',
  },
  {
    key: 's8',
    name: 'Evans, Noor',
    className: 'Period 3',
    status: 'turned-in',
  },
];

const BANKS: QuestionBankMetadata[] = range((i) => ({
  id: `bank-${i}`,
  title: `Question bank ${i + 1}`,
  driveFileId: `drive-bank-${i}`,
  questionCount: 20 + i,
  targetIds: [],
  targetCounts: {},
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const QUIZ_CONFIG: QuizConfig = {
  view: 'manager',
  selectedQuizId: null,
  selectedQuizTitle: null,
  activeAssignmentId: null,
  activeLiveSessionCode: null,
  resultsSessionId: null,
};

const VA_SETTINGS: VideoActivitySessionSettings = {
  autoPlay: false,
  requireCorrectAnswer: false,
  allowSkipping: true,
};

const ACTIVITIES: VideoActivityMetadata[] = range((i) => ({
  id: `va-${i}`,
  title: `Video lesson ${i + 1}`,
  youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  driveFileId: `drive-va-${i}`,
  questionCount: 4 + i,
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const VA_ASSIGNMENTS: VideoActivityAssignment[] = range((i) => ({
  id: `vaa-${i}`,
  activityId: `va-${i}`,
  activityTitle: `Video lesson ${i + 1}`,
  activityDriveFileId: `drive-va-${i}`,
  periodNames: SIS_CLASSES[i % 4],
  teacherUid: 'mock-user-id',
  sessionSettings: VA_SETTINGS,
  status: i % 2 === 0 ? 'active' : 'inactive',
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const GL_SETS: GuidedLearningSetMetadata[] = range((i) => ({
  id: `gl-${i}`,
  title: `Guided tour ${i + 1}`,
  stepCount: 5 + i,
  mode: 'structured',
  imageUrl: '',
  driveFileId: `drive-gl-${i}`,
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const GL_ASSIGNMENTS: GuidedLearningAssignment[] = range((i) => ({
  id: `gla-${i}`,
  setId: `gl-${i}`,
  setTitle: `Guided tour ${i + 1}`,
  sessionId: `gls-${i}`,
  teacherUid: 'mock-user-id',
  status: i % 2 === 0 ? 'active' : 'archived',
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const MINI_APPS: MiniAppItem[] = range((i) => ({
  id: `app-${i}`,
  title: `Mini app ${i + 1}`,
  // Every third app has no way to send results, for the library marker.
  html:
    i % 3 === 1
      ? '<p>Hello</p>'
      : '<script>SpartBoard.submit({ items: [] })</script>',
  createdAt: NOW - i * 3600_000,
}));

const MINI_APP_ASSIGNMENTS: MiniAppAssignment[] = range((i) => ({
  id: `maa-${i}`,
  sessionId: `mas-${i}`,
  appId: `app-${i}`,
  appTitle: i === 0 ? 'Interactive 3D Brain Explorer' : `Mini app ${i + 1}`,
  assignmentName:
    i === 0 ? 'Interactive 3D Brain Explorer' : `Mini app ${i + 1}`,
  teacherUid: 'mock-user-id',
  status: i % 2 === 0 ? 'active' : 'inactive',
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
  mode: 'submissions',
  rosterIds: i % 3 === 0 ? ['roster-3', 'roster-4'] : ['roster-5'],
}));

const FLASHCARD_SETS: FlashcardSet[] = range((i) => ({
  id: `fc-${i}`,
  title: `Vocabulary set ${i + 1}`,
  termLanguage: 'en',
  definitionLanguage: 'en',
  cards: range((c) => ({
    id: `c-${c}`,
    term: `t${c}`,
    definition: `d${c}`,
  })).slice(0, 8 + (i % 17)),
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const FC_MODES = ['write', 'speak', 'test', 'flashcards'] as const;
const FC_PERIODS = SIS_CLASSES;
const FC_ROSTER_IDS = [
  ['roster-3'],
  ['roster-3', 'roster-5'],
  ['roster-4'],
  [],
];

const FLASHCARD_ASSIGNMENTS: FlashcardAssignment[] = range((i) => ({
  id: `fca-${i}`,
  sessionId: `fcs-${i}`,
  setId: `fc-${i}`,
  setTitle: `Vocabulary set ${i + 1}`,
  teacherUid: 'mock-user-id',
  kind: i % 5 === 4 ? 'study' : 'check',
  ...(i % 5 === 4 ? {} : { checkMode: FC_MODES[i % 4] }),
  ...(i % 3 === 1 ? { cardSelection: { mode: 'random', count: 10 } } : {}),
  periodNames: FC_PERIODS[i % 4],
  rosterIds: FC_ROSTER_IDS[i % 4],
  ...(i % 4 === 1 ? { scoreVisibility: 'score' } : {}),
  // Every third live one is per-period and not started, to show Paused / Start.
  ...(i % 6 === 2
    ? {
        accessMode: 'assessment' as const,
        periodAccess: {
          'roster-4': {
            state: 'closed' as const,
            openAt: null,
            closeAt: null,
            bellPeriodId: '4',
            verified: true,
            label: 'Period 4',
          },
        },
      }
    : {}),
  status: i % 2 === 0 ? 'active' : 'ended',
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const WALLS: ActivityWallLibraryEntry[] = range((i) => ({
  id: `wall-${i}`,
  title: `Discussion wall ${i + 1}`,
  prompt: 'What did you notice?',
  mode: 'text',
  moderationEnabled: false,
  identificationMode: 'anonymous',
  createdAt: NOW - i * 3600_000,
  updatedAt: NOW - i * 3600_000,
}));

const LIBRARY_HARNESS_VIEWS = [
  'quiz',
  'quiz-assigned',
  'assignments-hub',
  'flashcards-assigned',
  'writing-assigned',
  'mini-app-assigned',
  'guided-learning-assigned',
  'video-activity',
  'video-activity-assigned',
  'guided-learning',
  'mini-app',
  'flashcards',
  'activity-wall',
  'activity-wall-face',
  'review',
  'bell-reminder',
] as const;
type HarnessView = (typeof LIBRARY_HARNESS_VIEWS)[number];

const ROSTERS: ClassRoster[] = [3, 4, 5].map((n) => ({
  id: `roster-${n}`,
  name: `SPANISH II A(${n})`,
  driveFileId: null,
  studentCount: 0,
  createdAt: NOW,
  students: [],
  bellPeriod: { buildingId: 'dev', periodId: String(n) },
}));

// ?live=1: the first quiz and video are live for classes (3) and (5), for Assign's live-class choice.
const LIVE_ON = new URLSearchParams(window.location.search).get('live') === '1';
const liveCopies = <A extends { id: string; status: string }>(
  base: A,
  extra: Partial<A>
): A[] =>
  ['roster-3', 'roster-5'].map((rosterId, i) => ({
    ...base,
    ...extra,
    id: `${base.id}-live-${i}`,
    status: 'active',
    rosterIds: [rosterId],
    periodNames: [ROSTERS.find((r) => r.id === rosterId)?.name ?? ''],
    periodAccess: undefined,
    createdAt: NOW + i,
  }));
const asyncTrue = (): Promise<boolean> => Promise.resolve(true);

const BELLS: Record<string, [number, number]> = {
  '3': [9 * 60 + 5, 9 * 60 + 52],
  '4': [10 * 60, 10 * 60 + 47],
  '5': [11 * 60 + 40, 12 * 60 + 27],
};

const PERIOD_ACCESS: AssignPeriodAccessContext = {
  bellOptions: [],
  bellWindow: (roster, date) => {
    const bell = roster.bellPeriod && BELLS[roster.bellPeriod.periodId];
    if (!bell) return null;
    const at = (min: number) => {
      const d = new Date(date);
      d.setHours(0, min, 0, 0);
      return d.getTime();
    };
    return { openAt: at(bell[0]), closeAt: at(bell[1]) };
  },
  onTagRoster: noop,
};

// ?picked=1 puts runs sent to picked students on the In progress tab.
const PICKED_ON =
  new URLSearchParams(window.location.search).get('picked') === '1';

// ?district=1 adds District library banks and their read-only preview.
const WITH_DISTRICT =
  new URLSearchParams(window.location.search).get('district') === '1';
const DISTRICT_FOLDERS = {
  science: { name: 'Grade 8 Science', parentId: null, order: 0 },
};
const DISTRICT_SOURCES: BankSource[] = [
  ['Arizona Meteor (2025)', 3],
  ['Barn Bluff Formation (2025)', 4],
  ['Carbon Capture (2025)', 4],
].map(([title, count], i) => ({
  key: `district-group-${i}`,
  kind: 'district' as const,
  bankId: `district-item-${i}`,
  syncGroupId: `district-group-${i}`,
  syncOwnerUid: 'admin-1',
  title: title as string,
  questionCount: count as number,
  targetIds: [],
  targetCounts: {},
}));
const DISTRICT_FOLDER_IDS = new Map(
  DISTRICT_SOURCES.map((s) => [s.bankId, 'science'])
);
const districtPreview = (source: BankSource): QuizData => ({
  id: source.bankId,
  title: source.title,
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'q1',
      timeLimit: 0,
      type: 'MC',
      text: 'About how fast was the meteor moving when it entered the atmosphere?',
      correctAnswer: '15 kilometers per second',
      incorrectAnswers: [
        '15 meters per second',
        '150 kilometers per hour',
        '1,500 kilometers per second',
      ],
    },
    {
      id: 'q2',
      timeLimit: 0,
      type: 'FIB',
      text: 'The crater it left is called Meteor ______.',
      correctAnswer: 'Crater',
      incorrectAnswers: [],
    },
  ],
});

export const QuizView: React.FC<{
  variant?: 'quiz' | 'review';
  assigned?: boolean;
  initialTab?: QuizManagerTab;
  /** The Library page: no tabs, and the page owns the tab. */
  page?: {
    tab: QuizManagerTab;
    onTabChange: (tab: QuizManagerTab) => void;
    onEdit: () => void;
    onEditBank: () => void;
  };
}> = ({ variant, assigned = false, initialTab, page }) => {
  const [previewing, setPreviewing] = useState<QuizData | null>(null);
  const [ownTab, setOwnTab] = useState<QuizManagerTab>(
    initialTab ?? (assigned ? 'active' : 'library')
  );
  const tab = page?.tab ?? ownTab;
  const setTab = page?.onTabChange ?? setOwnTab;
  const [reopening, setReopening] = useState(false);
  const [exporting, setExporting] = useState(false);
  // ?publish=1 opens Publish scores at load for screenshots.
  const [bulkPub, setBulkPub] = useState(() =>
    new URLSearchParams(window.location.search).get('publish') === '1' ? 1 : 0
  );
  const [quizzes, setQuizzes] = useState(QUIZZES);
  const [banks, setBanks] = useState(BANKS);
  const moveBank = (bankId: string, folderId: string | null): Promise<void> => {
    setBanks((prev) =>
      prev.map((b) =>
        b.id === bankId ? { ...b, libraryFolderId: folderId } : b
      )
    );
    return Promise.resolve();
  };
  const reorderQuizzes = (ids: string[]): void =>
    setQuizzes((prev) => prev.map((q) => ({ ...q, order: ids.indexOf(q.id) })));
  if (previewing) {
    return <QuizPreview quiz={previewing} onBack={() => setPreviewing(null)} />;
  }
  return (
    <>
      <QuizManager
        variant={variant}
        userId="mock-user-id"
        quizzes={quizzes}
        onReorderQuizzes={reorderQuizzes}
        loading={false}
        error={null}
        onNew={noop}
        onImport={noop}
        onEdit={page?.onEdit ?? noop}
        onPreview={noop}
        onStudentView={noop}
        onDuplicate={noop}
        onAssignOnPaper={noop}
        onReadPaperQuestions={noop}
        onExport={() => setExporting(true)}
        onShareWithPlc={noop}
        onBulkShareWithPlc={noop}
        onShareBankWithPlc={noop}
        onAssign={noop}
        onResults={noop}
        onDelete={noop}
        onShare={noop}
        rosters={PICKED_ON ? [...ROSTERS, ...ASSIGNED_ROSTERS] : ROSTERS}
        periodAccess={PERIOD_ACCESS}
        config={QUIZ_CONFIG}
        managerTab={tab}
        pageTitle={
          page ? (tab === 'banks' ? 'Question banks' : 'Quizzes') : undefined
        }
        onTabChange={setTab}
        banks={banks}
        onMoveBankToLibraryFolder={moveBank}
        banksLoading={false}
        sharedBankSources={[]}
        {...(WITH_DISTRICT
          ? {
              districtBankSources: DISTRICT_SOURCES,
              districtFolders: DISTRICT_FOLDERS,
              districtItemFolderIds: DISTRICT_FOLDER_IDS,
              onPreviewBank: (source: BankSource) =>
                setPreviewing(districtPreview(source)),
            }
          : {})}
        onNewBank={noop}
        onImportBank={noop}
        onEditBank={page?.onEditBank ?? noop}
        onDuplicateBank={noop}
        onDeleteBank={noop}
        assignments={[
          ...(PICKED_ON
            ? ASSIGNED_FIXTURES.filter((a) => a.targetMode === 'students').map(
                (a) => ({
                  ...a,
                  periodNames: (a.rosterIds ?? []).map(
                    (id) =>
                      ASSIGNED_ROSTERS.find((r) => r.id === id)?.name ?? id
                  ),
                })
              )
            : []),
          ...(LIVE_ON ? liveCopies(QUIZ_ASSIGNMENTS[0], {}) : []),
          ...QUIZ_ASSIGNMENTS.map((a, i): QuizAssignment =>
            i === 1
              ? {
                  ...a,
                  paper: true,
                  paperBatchId: 'batch-1',
                  hasPaperResponses: true,
                  scoreVisibility: 'score-only' as const,
                }
              : i === 2
                ? { ...a, sync: { groupId: 'g1', syncedVersion: 1 } }
                : i === 4
                  ? // Assigned before the quiz's last save: shows "Edited since assigned".
                    { ...a, createdAt: a.createdAt - 7200_000 }
                  : a
          ),
        ]}
        syncedGroups={
          new Map([['g1', { id: 'g1', version: 2, title: 'Synced' } as never]])
        }
        onSyncAssignment={asyncNoop}
        assignmentsLoading={false}
        onArchiveResults={asyncNoop}
        onArchiveMonitor={asyncNoop}
        onArchiveStudentView={asyncNoop}
        onArchiveEditSettings={noop}
        onArchiveShare={asyncNoop}
        onArchiveSharePlcResults={noop}
        onArchiveStopSharingPlc={asyncNoop}
        onArchivePublishScores={asyncNoop}
        onArchiveUnpublishScores={asyncNoop}
        onArchivePauseResume={asyncNoop}
        onArchiveDeactivate={asyncNoop}
        onArchiveReopen={asyncNoop}
        onArchiveReopenStudents={() => setReopening(true)}
        onArchiveDelete={asyncNoop}
        onImportPaperResponses={noop}
        onReprintPaperSheets={noop}
        {...(LIVE_ON ? { onAddClassesToAssignment: asyncTrue } : {})}
        {...(assigned
          ? {
              quizzes: [...quizzes, ...ASSIGNED_QUIZZES],
              rosters: ASSIGNED_ROSTERS,
              assignments: ASSIGNED_FIXTURES,
              onLoadQuizData: loadAssignedQuiz,
              onArchiveDeleteMany: bulkNoop,
              onArchivePublishMany: (list: unknown[]) =>
                setBulkPub(list.length),
              config: { ...QUIZ_CONFIG, activeAssignmentId: 'eco' },
              classLifecycle: {
                pauseAssignment: asyncNoop,
                resumeAssignment: asyncNoop,
                deactivateAssignment: asyncNoop,
                reopenAssignment: asyncNoop,
              },
            }
          : {})}
      />
      {bulkPub > 0 && (
        <PublishScoresModal
          assignmentTitle={`${bulkPub} assignments`}
          currentVisibility={undefined}
          showProtection
          onClose={() => setBulkPub(0)}
          onConfirm={() => setBulkPub(0)}
        />
      )}
      {exporting && (
        <QuizExportModal
          quiz={QUIZ_EXPORT_FIXTURE}
          onClose={() => setExporting(false)}
          onError={noop}
        />
      )}
      <ReopenStudentsDialog
        isOpen={reopening}
        title="Reopen for selected students"
        students={REOPEN_STUDENTS}
        onClose={() => setReopening(false)}
        onConfirm={() => {
          setReopening(false);
          return Promise.resolve();
        }}
      />
    </>
  );
};

// The Edit classes dialog over a fixture row; the row's classes default to the first two rosters.
const useEditClasses = () => {
  const [editing, setEditing] = useState<{ rosterIds?: string[] } | null>(null);
  const dialog = editing && (
    <AssignmentClassesModal
      rosters={ROSTERS}
      assignment={{
        ...editing,
        rosterIds: editing.rosterIds ?? ['roster-3', 'roster-4'],
      }}
      onClose={() => setEditing(null)}
      onSave={asyncNoop}
    />
  );
  return { open: setEditing, dialog };
};

export const VideoActivityView: React.FC = () => {
  const edit = useEditClasses();
  return (
    <>
      <VideoActivityManagerView onArchiveEditClasses={edit.open} />
      {edit.dialog}
    </>
  );
};

const VA_LIFECYCLE = videoActivityLifecycle({
  pauseAssignment: asyncNoop,
  resumeAssignment: asyncNoop,
  deactivateAssignment: asyncNoop,
  reactivateAssignment: asyncNoop,
});

export const VideoActivityAssignedView: React.FC = () => (
  <VaAssignedFixture.Provider
    value={{
      responses: VA_ASSIGNED_RESPONSES,
      questions: VA_ASSIGNED_QUESTIONS,
    }}
  >
    <VideoActivityManager
      initialTab="active"
      userId="mock-user-id"
      activities={ACTIVITIES}
      loading={false}
      error={null}
      onNew={noop}
      onImport={noop}
      onEdit={noop}
      onDelete={noop}
      onAssign={() => Promise.resolve('')}
      rosters={ASSIGNED_ROSTERS}
      assignments={VA_ASSIGNED_FIXTURES}
      assignmentsLoading={false}
      onArchiveCopyUrl={noop}
      onArchiveMonitor={noop}
      onArchiveResults={noop}
      onArchivePublishScores={noop}
      onArchiveDeactivate={asyncNoop}
      onArchivePauseResume={asyncNoop}
      onArchiveReactivate={asyncNoop}
      onArchiveDelete={asyncNoop}
      onArchiveDeleteMany={bulkNoop}
      onArchivePublishMany={() => undefined}
      classLifecycle={VA_LIFECYCLE}
    />
  </VaAssignedFixture.Provider>
);

const VideoActivityManagerView: React.FC<{
  onArchiveEditClasses: (a: VideoActivityAssignment) => void;
}> = ({ onArchiveEditClasses }) => (
  <VideoActivityManager
    onArchiveEditClasses={onArchiveEditClasses}
    userId="mock-user-id"
    activities={ACTIVITIES}
    loading={false}
    error={null}
    onNew={noop}
    onImport={noop}
    onEdit={noop}
    onDuplicate={noop}
    onShareWithPlc={noop}
    onDelete={noop}
    onAssign={() => Promise.resolve('')}
    rosters={ROSTERS}
    periodAccess={PERIOD_ACCESS}
    assignments={
      LIVE_ON
        ? [...liveCopies(VA_ASSIGNMENTS[0], {}), ...VA_ASSIGNMENTS]
        : VA_ASSIGNMENTS
    }
    assignmentsLoading={false}
    {...(LIVE_ON ? { onAddClassesToAssignment: asyncTrue } : {})}
  />
);

export const GuidedLearningView: React.FC = () => {
  const edit = useEditClasses();
  return (
    <>
      <GuidedLearningManagerView onAssignmentEditClasses={edit.open} />
      {edit.dialog}
    </>
  );
};

const GuidedLearningManagerView: React.FC<{
  onAssignmentEditClasses: (a: GuidedLearningAssignment) => void;
  assigned?: boolean;
}> = ({ onAssignmentEditClasses, assigned = false }) => (
  <GuidedLearningManager
    onAssignmentEditClasses={onAssignmentEditClasses}
    {...(assigned
      ? {
          classLifecycle: NOOP_RUN_LIFECYCLE,
          rosters: ASSIGNED_ROSTERS,
          assignedFocusCounter: 1,
          initialTab: 'active' as const,
          onAssignmentDeleteMany: bulkNoop,
          onAssignmentPublishMany: () => undefined,
        }
      : {})}
    userId="mock-user-id"
    sets={GL_SETS}
    buildingSets={[]}
    assignments={assigned ? GL_ASSIGNED : GL_ASSIGNMENTS}
    loading={false}
    buildingLoading={false}
    assignmentsLoading={false}
    isDriveConnected
    isAdmin={false}
    onPlay={noop}
    onEdit={noop}
    onAssign={noop}
    onDeletePersonal={noop}
    onBulkDeletePersonal={() => Promise.resolve(false)}
    onDeleteBuilding={noop}
    onCreateNewPersonal={noop}
    onCreateNewBuilding={noop}
    onOpenAIAuthoring={noop}
    onReorderPersonal={asyncNoop}
    recentSessionIds={{}}
    onViewResults={noop}
    onAssignmentCopyLink={noop}
    onAssignmentOpenResults={noop}
    onAssignmentArchive={noop}
    onAssignmentUnarchive={noop}
    onAssignmentDelete={noop}
  />
);

const MONITOR_NAMES = new Map(
  [
    ['Ava', 'Martinez'],
    ['Liam', 'Johnson'],
    ['Noah', 'Nguyen'],
    ['Emma', 'Olson'],
    ['Mia', 'Fitzgerald-Hernandez'],
    ['J', 'Lee'],
  ].map(([givenName, familyName], i) => [`p${i}`, { givenName, familyName }])
);
const MONITOR_SUBMISSIONS = [0, 3].map((i) => ({
  id: `p${i}`,
  submittedAt: NOW + i * 60_000,
  payload: { completed: true, levelReached: i + 2 },
}));

export const MiniAppView: React.FC<{ assigned?: boolean }> = ({
  assigned = false,
}) => {
  const [tab, setTab] = useState<LibraryTab>(assigned ? 'active' : 'library');
  const [monitoring, setMonitoring] = useState<MiniAppAssignment | null>(null);
  const [periods, setPeriods] = useState<Record<string, PeriodAccess>>(() =>
    Object.fromEntries(
      ROSTERS.slice(0, 2).map((r) => [
        r.id,
        {
          state: 'closed' as const,
          openAt: null,
          closeAt: null,
          bellPeriodId: null,
          verified: true,
          label: r.name,
          rosterId: r.id,
        },
      ])
    )
  );
  const setState = (key: string, state: PeriodAccess['state']) =>
    setPeriods((prev) => ({ ...prev, [key]: { ...prev[key], state } }));
  const edit = useEditClasses();
  return (
    <>
      {edit.dialog}
      {monitoring && (
        <MiniAppSubmissionsMonitor
          pageViews={
            new URLSearchParams(window.location.search).has('page') ? (
              <AssignmentPageViews
                view="students"
                onView={() => undefined}
                tourWidgetType="miniApp"
              />
            ) : undefined
          }
          session={
            {
              id: monitoring.sessionId,
              assignmentName: monitoring.assignmentName,
              status: monitoring.status === 'active' ? 'active' : 'ended',
              rosterIds: ['roster-3', 'roster-4'],
              accessMode: 'assessment',
              periodAccess: periods,
            } as unknown as MiniAppSession
          }
          assignmentName={monitoring.assignmentName}
          submissions={MONITOR_SUBMISSIONS}
          loading={false}
          error={null}
          names={MONITOR_NAMES}
          namesLoading={false}
          namesError={false}
          periodActions={
            monitoring.status === 'active'
              ? ({
                  startPeriod: (key: string) => {
                    setState(key, 'open');
                    return asyncNoop();
                  },
                  pausePeriod: (key: string) => {
                    setState(key, 'paused');
                    return asyncNoop();
                  },
                  extendPeriod: asyncNoop,
                } as unknown as PeriodAccessActions)
              : undefined
          }
          orgId={null}
          onClose={() => setMonitoring(null)}
        />
      )}
      <MiniAppManager
        onArchiveMonitor={setMonitoring}
        onArchiveResults={setMonitoring}
        assignmentClassNames={(a) =>
          ROSTERS.filter((r) => a.rosterIds?.includes(r.id)).map((r) => r.name)
        }
        onArchiveEditClasses={edit.open}
        userId="mock-user-id"
        tab={tab}
        onTabChange={setTab}
        personalLibrary={MINI_APPS}
        globalLibrary={[]}
        assignments={assigned ? MA_ASSIGNED : MINI_APP_ASSIGNMENTS}
        {...(assigned
          ? {
              classLifecycle: NOOP_RUN_LIFECYCLE,
              rosters: ASSIGNED_ROSTERS,
              onArchiveDeleteMany: bulkNoop,
              onArchivePublishMany: () => undefined,
            }
          : {})}
        onCreate={noop}
        onEdit={noop}
        onDelete={noop}
        onDuplicate={noop}
        onShare={noop}
        onRun={noop}
        onAssign={noop}
        onShowAssignments={noop}
        onReorder={noop}
        onSaveGlobalToLibrary={noop}
        savingGlobalId={null}
        onImport={noop}
        onExport={noop}
        onArchiveCopyUrl={noop}
        onArchiveEnd={noop}
        onArchiveDelete={noop}
      />
    </>
  );
};

const FIXTURE_FOLDER_IDS = [
  'unit-1',
  'unit-1',
  'unit-1',
  'unit-2-wk1',
  'unit-2-wk1',
  'unit-2-wk2',
  'unit-2-wk2-quiz',
  'unit-2-wk2-quiz',
  'review',
  null,
  null,
  null,
];

const FIXTURE_PLC = (id: string, name: string, count: number): Plc =>
  ({
    id,
    name,
    memberUids: Array.from({ length: count }, (_, i) => `${id}-m${i}`),
    memberEmails: Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `${id}-m${i}`,
        `teacher${i}@orono.k12.mn.us`,
      ])
    ),
  }) as unknown as Plc;
const FIXTURE_PLCS = [
  FIXTURE_PLC('plc-g6', 'Grade 6 World Languages', 5),
  FIXTURE_PLC('plc-dept', 'Spanish Department', 9),
];
const wait = () => new Promise<void>((r) => setTimeout(r, 400));
// Folder sharing on fixtures: one set already shared with the first PLC.
const FIXTURE_FOLDER_PLC_SHARE = {
  plcs: FIXTURE_PLCS,
  shareOne: wait,
  updateOne: wait,
  loadEntries: (plc: Plc) =>
    Promise.resolve(
      plc.id === 'plc-g6' ? [{ id: FLASHCARD_SETS[0]?.id ?? '', data: {} }] : []
    ),
};

export const FlashcardsView: React.FC<{ assigned?: boolean }> = ({
  assigned = false,
}) => {
  const [tab, setTab] = useState<LibraryTab>(assigned ? 'active' : 'library');
  const [sets, setSets] = useState(() =>
    FLASHCARD_SETS.map((set, i) => ({
      ...set,
      folderId: FIXTURE_FOLDER_IDS[i] ?? null,
    }))
  );
  const folders = useFixtureFolders((itemId, folderId) =>
    setSets((prev) =>
      prev.map((set) => (set.id === itemId ? { ...set, folderId } : set))
    )
  );
  const [settingsFor, setSettingsFor] = useState<FlashcardAssignment | null>(
    null
  );
  return (
    <>
      {settingsFor && (
        <FlashcardAssignmentSettingsModal
          assignment={settingsFor}
          rosters={ROSTERS}
          onClose={() => setSettingsFor(null)}
          onSave={() => Promise.resolve()}
        />
      )}
      <FlashcardLibrary
        userId="mock-user-id"
        sets={sets}
        loading={false}
        error={null}
        folders={folders}
        assignments={
          assigned ? FLASHCARD_ASSIGNED_FIXTURES : FLASHCARD_ASSIGNMENTS
        }
        assignmentsLoading={false}
        {...(assigned
          ? {
              rosters: ASSIGNED_ROSTERS,
              pinnedAssignmentId: 'new',
              onAssignmentDeleteMany: bulkNoop,
              onAssignmentPublishMany: () => undefined,
              classLifecycle: {
                end: asyncNoop,
                reopen: asyncNoop,
                onWindowCleared: asyncNoop,
              },
            }
          : {})}
        tab={tab}
        onTabChange={setTab}
        onNew={noop}
        onImport={noop}
        onEdit={noop}
        onPresent={noop}
        onShare={noop}
        onDuplicate={noop}
        onAssign={noop}
        onDelete={noop}
        onAssignmentResults={noop}
        onAssignmentPublishScores={noop}
        onAssignmentUnpublishScores={noop}
        onAssignmentEnd={noop}
        onAssignmentReopen={noop}
        onAssignmentDelete={noop}
        onShareWithPlc={noop}
        folderPlcShare={FIXTURE_FOLDER_PLC_SHARE}
        onAssignmentStopSharingWithPlc={noop}
        onAssignmentMonitor={noop}
        onAssignmentSettings={setSettingsFor}
        onBulkDelete={() => Promise.resolve(false)}
      />
    </>
  );
};

export const ActivityWallView: React.FC = () => (
  <WallLibraryModal
    open
    onClose={noop}
    uid="mock-user-id"
    entries={WALLS}
    activeEntryId={null}
    readOnly={false}
    onOpenOnBoard={noop}
    onCreate={noop}
    onEdit={noop}
    onDuplicate={asyncNoop}
    onDelete={asyncNoop}
    onClearPosts={asyncNoop}
    addToast={noop}
    confirm={() => Promise.resolve(false)}
  />
);

const WALL_FACE_WIDGET = {
  id: 'harness-wall',
  type: 'activity-wall',
  x: 0,
  y: 0,
  w: 960,
  h: 560,
  z: 1,
  flipped: false,
  config: {},
} as WidgetData;

export const ActivityWallFaceView: React.FC = () => {
  const [walls, setWalls] = useState(() =>
    WALLS.map((wall, i) => ({
      ...wall,
      folderId: FIXTURE_FOLDER_IDS[i] ?? null,
    }))
  );
  const folders = useFixtureFolders((itemId, folderId) =>
    setWalls((prev) =>
      prev.map((wall) => (wall.id === itemId ? { ...wall, folderId } : wall))
    )
  );
  return (
    <ActivityWallManager
      widget={WALL_FACE_WIDGET}
      uid="mock-user-id"
      entries={walls}
      loading={false}
      activeEntryId="wall-0"
      readOnly={false}
      onOpenOnBoard={noop}
      onCreate={noop}
      onEdit={noop}
      onDuplicate={asyncNoop}
      onDelete={asyncNoop}
      onClearPosts={asyncNoop}
      onReorder={asyncNoop}
      onConfigChange={noop}
      addToast={noop}
      confirm={() => Promise.resolve(false)}
      folders={folders}
    />
  );
};

export const ReviewView: React.FC = () => <QuizView variant="review" />;
// ?held-dialog shows the Close notice for the fixture's held students.
const HELD_DIALOG = new URLSearchParams(window.location.search).has(
  'held-dialog'
);
const HELD_HOLD = ASSIGNED_FIXTURES.find((a) => a.id === 'mitosis')?.passHold;
const HELD_PREVIEW = heldStudents(HELD_HOLD, Date.now());
const HeldDialogPreview: React.FC = () => {
  return (
    <AssignedHeldDialog
      run={{ id: 'mitosis' }}
      classLabel="Period 2"
      students={HELD_PREVIEW}
      edit={{
        teacherUid: 'mock-user-id',
        assignmentId: 'mitosis',
        hold: HELD_HOLD,
      }}
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      onClose={noop}
    />
  );
};
// ?list shows the Assigned list as an account without the assignment page sees it.
const LIST_LAYOUT = new URLSearchParams(window.location.search).has('list');
const WithoutAssignmentPage: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const auth = useContext(AuthContext);
  const value = useMemo(
    () =>
      auth && {
        ...auth,
        canAccessFeature: (id: GlobalFeature) =>
          id !== 'assignment-page' && auth.canAccessFeature(id),
      },
    [auth]
  );
  return LIST_LAYOUT && value ? (
    <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
  ) : (
    <>{children}</>
  );
};
export const QuizAssignedView: React.FC = () => (
  <WithoutAssignmentPage>
    <AssignedResponsesFixture.Provider value={ASSIGNED_RESPONSES}>
      <HeldNamesFixture.Provider value={HELD_NAMES}>
        <HeldRefKeysFixture.Provider value={HELD_REF_KEYS}>
          <QuizView assigned />
          {HELD_DIALOG && <HeldDialogPreview />}
        </HeldRefKeysFixture.Provider>
      </HeldNamesFixture.Provider>
    </AssignedResponsesFixture.Provider>
  </WithoutAssignmentPage>
);

// The sidebar Assignments hub on fixtures for every kind (ASSIGNED_TAB.md D18).
const AssignmentsHubView: React.FC = () => {
  const dashboard = useContext(DashboardContext);
  const value = useMemo(
    () =>
      ({ ...dashboard, rosters: ASSIGNED_ROSTERS }) as DashboardContextValue,
    [dashboard]
  );
  return (
    <DashboardContext.Provider value={value}>
      <UnifiedAssignmentsFixture.Provider value={HUB_FIXTURE}>
        <AssignedResponsesFixture.Provider value={ASSIGNED_RESPONSES}>
          <AssignmentsHubModal onClose={() => undefined} />
        </AssignedResponsesFixture.Provider>
      </UnifiedAssignmentsFixture.Provider>
    </DashboardContext.Provider>
  );
};

export const FlashcardsAssignedView: React.FC = () => (
  <RunAssignedResponsesFixture.Provider value={FLASHCARD_ASSIGNED_RESPONSES}>
    <FlashcardsView assigned />
  </RunAssignedResponsesFixture.Provider>
);

const WRITING_FIXTURE = {
  counts: WRITING_ASSIGNED_COUNTS,
  grading: WRITING_ASSIGNED_GRADING,
};
export const WritingAssignedView: React.FC = () => {
  const [tab, setTab] = useState<LibraryTab>('active');
  const { canAccessFeature } = useAuth();
  return (
    <WritingAssignedFixture.Provider value={WRITING_FIXTURE}>
      <HeldNamesFixture.Provider value={HELD_NAMES}>
        <LibraryShell
          widgetLabel="Writing"
          widgetType="writing"
          tab={tab}
          onTabChange={setTab}
          counts={{ library: 4 }}
          tabLabels={{ archive: 'Completed' }}
          visibleTabs={['library', 'active', 'archive']}
          assignedLayout
        >
          <WritingAssignedTab
            split={canAccessFeature('assignment-page')}
            records={WRITING_ASSIGNED_FIXTURES}
            loading={false}
            rosters={ASSIGNED_ROSTERS}
            onMonitor={noop}
            onResults={noop}
            onDelete={noop}
            onBulkDelete={bulkNoop}
          />
        </LibraryShell>
      </HeldNamesFixture.Provider>
    </WritingAssignedFixture.Provider>
  );
};

export const MiniAppAssignedView: React.FC = () => (
  <RunAssignedResponsesFixture.Provider value={RUN_ASSIGNED_RESPONSES}>
    <MiniAppView assigned />
  </RunAssignedResponsesFixture.Provider>
);
export const GuidedLearningAssignedView: React.FC = () => (
  <RunAssignedResponsesFixture.Provider value={RUN_ASSIGNED_RESPONSES}>
    <GuidedLearningManagerView onAssignmentEditClasses={noop} assigned />
  </RunAssignedResponsesFixture.Provider>
);

// The bell reminder card and the make-up dialog on fixtures (ASSIGNED_LIST_AND_PAGE B1 to M5).
const BELL_STATE =
  new URLSearchParams(window.location.search).get('state') ?? 'bell';
// ?kind= shows the make-up dialog as another kind opens it.
const MAKE_UP_KIND = (new URLSearchParams(window.location.search).get('kind') ??
  'quiz') as keyof typeof LIBRARY_HEADER_ACCENTS;
const MAKE_UP_TITLES: Record<string, string> = {
  quiz: 'Cells Quiz',
  writing: 'Memoir Draft',
  'video-activity': 'Photosynthesis Video',
  miniApp: 'Fraction Builder',
  'guided-learning': 'Cell Parts Tour',
  flashcards: 'Mitosis Vocabulary',
};
const bellEntry = (title: string, classLabel = 'Period 2'): BellEntry => ({
  sourceKey: `quiz:${title}`,
  kind: 'quiz',
  id: title,
  title,
  classKey: 'P2',
  classLabel,
  dismissKey: title,
});
const BELL_CARDS: Record<string, BellCard> = {
  bell: {
    kind: 'bell',
    classLabel: 'Period 2',
    entries: [bellEntry('Cells Quiz')],
    sinceYesterday: false,
  },
  'bell-several': {
    kind: 'bell',
    classLabel: 'Period 2',
    entries: [
      bellEntry('Cells Quiz'),
      bellEntry('Mitosis Vocabulary Check'),
      bellEntry('Lab Safety'),
    ],
    sinceYesterday: false,
  },
  clock: {
    kind: 'clock',
    classLabel: 'Period 2',
    entries: [bellEntry(MAKE_UP_TITLES[MAKE_UP_KIND] ?? 'Cells Quiz')],
    sinceYesterday: false,
  },
  stale: {
    kind: 'stale',
    classLabel: null,
    entries: [
      bellEntry('Cells Quiz'),
      bellEntry('Photosynthesis Exit Ticket', 'Period 5'),
    ],
    sinceYesterday: true,
  },
};
const MAKE_UP_STUDENTS: MakeUpStudent[] = [
  { uid: 'a', name: 'Abernathy-Castellanos, Maximiliana', started: false },
  { uid: 'b', name: 'Lee, J', started: false },
  { uid: 'c', name: 'Nguyen, Bao', started: true },
  { uid: 'd', name: 'Okafor, Chidinma', started: false },
];
const BellReminderView: React.FC = () => {
  const card = BELL_CARDS[BELL_STATE];
  return (
    <div className="fixed inset-0 bg-slate-700">
      {card && (
        <BellReminderCard card={card} onPrimary={noop} onSecondary={noop} />
      )}
      {BELL_STATE.startsWith('make-up') && (
        <MakeUpDialog
          title={MAKE_UP_TITLES[MAKE_UP_KIND] ?? 'Cells Quiz'}
          classLabel="Period 2"
          students={MAKE_UP_STUDENTS}
          defaultTime={{
            from: NOW + 22 * 3600_000,
            until: NOW + 23 * 3600_000,
          }}
          step={BELL_STATE === 'make-up' ? undefined : '1 of 2'}
          heading={
            BELL_STATE === 'make-up-schedule'
              ? 'Schedule for Period 2'
              : undefined
          }
          accent={LIBRARY_HEADER_ACCENTS[MAKE_UP_KIND]}
          nowMs={NOW}
          onSkip={noop}
          onSchedule={() => Promise.resolve()}
          onCancel={noop}
        />
      )}
    </div>
  );
};

const VIEW_COMPONENTS: Record<HarnessView, React.FC> = {
  quiz: QuizView,
  'video-activity': VideoActivityView,
  'guided-learning': GuidedLearningView,
  'mini-app': MiniAppView,
  flashcards: FlashcardsView,
  'activity-wall': ActivityWallView,
  'activity-wall-face': ActivityWallFaceView,
  review: ReviewView,
  'quiz-assigned': QuizAssignedView,
  'assignments-hub': AssignmentsHubView,
  'video-activity-assigned': VideoActivityAssignedView,
  'flashcards-assigned': FlashcardsAssignedView,
  'writing-assigned': WritingAssignedView,
  'mini-app-assigned': MiniAppAssignedView,
  'guided-learning-assigned': GuidedLearningAssignedView,
  'bell-reminder': BellReminderView,
};

const SIZE = new URLSearchParams(window.location.search);

const readView = (): HarnessView => {
  const requested = new URLSearchParams(window.location.search).get('view');
  return (LIBRARY_HARNESS_VIEWS as readonly string[]).includes(requested ?? '')
    ? (requested as HarnessView)
    : 'quiz';
};

// Just enough dashboard for library toasts (drag Undo) to show in the harness.
const HarnessToasts: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const value = useMemo(
    () =>
      ({
        toasts,
        addToast: (
          message: string,
          type: Toast['type'] = 'info',
          action?: Toast['action']
        ) =>
          setToasts((prev) => [
            ...prev,
            { id: String(prev.length + Date.now()), message, type, action },
          ]),
        removeToast: (id: string) =>
          setToasts((prev) => prev.filter((t) => t.id !== id)),
        rosters: ROSTERS,
      }) as unknown as DashboardContextValue,
    [toasts]
  );
  return (
    <DashboardContext.Provider value={value}>
      {children}
      <ToastContainer />
    </DashboardContext.Provider>
  );
};

export const LibraryManagersDevHarness: React.FC = () => {
  const [view, setView] = useState<HarnessView>(readView);
  const View = VIEW_COMPONENTS[view];
  return (
    <HarnessToasts>
      <DialogProvider>
        <AuthProvider>
          <div className="flex min-h-screen flex-col items-start gap-4 bg-slate-100 p-6">
            <select
              aria-label="Library"
              value={view}
              onChange={(e) => setView(e.target.value as HarnessView)}
              className="rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {LIBRARY_HARNESS_VIEWS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <div
              data-testid="library-harness-widget"
              className="relative overflow-hidden rounded-2xl bg-white shadow-lg"
              style={{
                width: Number(SIZE.get('w')) || 960,
                height: Number(SIZE.get('h')) || 560,
                containerType: 'size',
              }}
            >
              <View key={view} />
            </div>
          </div>
          <DialogContainer />
        </AuthProvider>
      </DialogProvider>
    </HarnessToasts>
  );
};
