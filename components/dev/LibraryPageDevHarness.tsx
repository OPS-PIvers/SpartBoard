// DEV-only: the Library page on fixtures (/library-page-dev; ?empty=1 for none, ?section=quizzes|banks|mini-apps|video-activities|activity-walls|writing|projects, ?open=quiz|bank).
import React, { useMemo, useState } from 'react';
import type {
  ClassRoster,
  GlobalMiniAppItem,
  MiniAppItem,
  QuestionBankData,
  QuizData,
  ActivityWallLayout,
  ActivityWallLibraryEntry,
  Rubric,
  VideoActivityData,
  VideoActivityMetadata,
} from '@/types';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import type { UseActivityWallLibraryResult } from '@/hooks/useActivityWallLibrary';
import type { ActivityWallsSource } from '@/components/libraryPage/ActivityWallsSection';
import { buildDefaultWall } from '@/utils/activityWallNormalize';
import { useFixtureFolders } from './fixtureFolders';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import type { Toast } from '@/types';
import {
  LibraryPage,
  type LibrarySection,
} from '@/components/libraryPage/LibraryPage';
import type { MiniAppsFixture } from '@/components/libraryPage/MiniAppsSection';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { QuizEditorModal } from '@/components/widgets/QuizWidget/components/QuizEditorModal';
import { BankEditorModal } from '@/components/widgets/QuizWidget/components/BankEditorModal';
import { QuizView } from './LibraryManagersDevHarness';
import {
  useProjectsFixtures,
  useWritingFixtures,
} from './libraryPageWritingProjectsFixtures';
import { ToastContainer } from '@/components/common/ToastContainer';
import { DialogContainer } from '@/components/common/DialogContainer';
import { DialogProvider } from '@/context/DialogContext';
import { AuthProvider } from '@/context/AuthContext';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';

const DAY = 86_400_000;
const NOW = Date.now();

const levels = (id: string, names: string[]) =>
  names.map((label, i) => ({
    id: `${id}-l${i}`,
    label,
    points: i + 1,
    description: '',
  }));

const FOUR = ['Beginning', 'Developing', 'Proficient', 'Advanced'];

const criteria = (id: string, names: string[], descriptions: string[][]) =>
  names.map((name, i) => ({
    id: `${id}-c${i}`,
    name,
    levels: levels(`${id}-c${i}`, FOUR).map((l, j) => ({
      ...l,
      description: descriptions[i]?.[j] ?? '',
    })),
  }));

const ESSAY: Rubric = {
  id: 'r1',
  title: 'Argument Essay',
  createdAt: NOW - 40 * DAY,
  updatedAt: NOW - 2 * DAY,
  criteria: criteria(
    'r1',
    ['Claim', 'Evidence', 'Reasoning', 'Counterclaim', 'Conventions'],
    [
      [
        'Claim is missing or unclear.',
        'Claim is stated but vague.',
        'Claim is clear and arguable.',
        'Claim is precise and sets up the whole essay.',
      ],
      [
        'Little or no evidence.',
        'Some evidence, loosely tied to the claim.',
        'Relevant evidence supports the claim.',
        'Strong, varied evidence from several sources.',
      ],
      [
        'Evidence is not explained.',
        'Some explanation of the evidence.',
        'Explains how the evidence supports the claim.',
        'Insightful reasoning that links every piece of evidence.',
      ],
      [
        'No counterclaim.',
        'Counterclaim is named.',
        'Counterclaim is named and answered.',
        'Counterclaim is answered with evidence.',
      ],
      [
        'Errors make the essay hard to read.',
        'Several errors distract the reader.',
        'Few errors.',
        'Nearly error free.',
      ],
    ]
  ),
};

const simple = (
  id: string,
  title: string,
  names: string[],
  days: number
): Rubric => ({
  id,
  title,
  createdAt: NOW - (days + 30) * DAY,
  updatedAt: NOW - days * DAY,
  criteria: criteria(id, names, []),
});

const RUBRICS: Rubric[] = [
  {
    ...simple(
      'r0',
      'AP Speaking - Project Presentation Rubric',
      ['Delivery', 'Content', 'Vocabulary', 'Grammar', 'Visuals'],
      0
    ),
  },
  ESSAY,
  simple(
    'r2',
    'Lab Report',
    ['Question', 'Hypothesis', 'Procedure', 'Data', 'Conclusion', 'Sources'],
    5
  ),
  simple(
    'r3',
    'Unit 1 & 2 DBQ Scoring Guide',
    ['Thesis', 'Context', 'Evidence', 'Analysis'],
    31
  ),
  simple(
    'r4',
    '3rd grade opinion writing',
    ['Opinion', 'Reasons', 'Linking words', 'Ending', 'Spelling'],
    41
  ),
  simple(
    'r5',
    'Socratic Seminar Participation (Semester 2)',
    ['Speaking', 'Listening', 'Text references'],
    60
  ),
  simple(
    'r6',
    'Group Project Teamwork',
    ['Shares work', 'Meets deadlines'],
    75
  ),
];

const appHtml = (title: string, color: string, body: string) =>
  `<!doctype html><html><body style="margin:0;font-family:Lexend,sans-serif;background:${color};color:#fff;display:grid;place-items:center;height:100vh;text-align:center"><div><h1 style="font-size:48px;margin:0 0 12px">${title}</h1><p style="font-size:20px;margin:0">${body}</p><button style="margin-top:24px;font-size:20px;padding:12px 28px;border-radius:12px;border:0;background:#fff;color:${color}">Start</button></div></body></html>`;

const app = (
  id: string,
  title: string,
  days: number,
  color: string,
  body: string,
  extra: Partial<MiniAppItem> = {}
): MiniAppItem => ({
  id,
  title,
  html: appHtml(title, color, body),
  createdAt: NOW - days * DAY,
  order: Number(id.slice(1)),
  ...extra,
});

const MINI_APPS: MiniAppItem[] = [
  app(
    'a0',
    'Fraction Pizza Builder',
    1,
    '#b45309',
    'Build a pizza with the fraction shown.'
  ),
  app(
    'a1',
    'States and Capitals Match',
    4,
    '#1d4ed8',
    'Drag each capital onto its state.'
  ),
  app(
    'a2',
    'Photosynthesis Sorting Game',
    9,
    '#15803d',
    'Sort each item into inputs and outputs.'
  ),
  app(
    'a3',
    'Unit 4 Review: Causes of the American Revolution (Period 3 and Period 6)',
    20,
    '#7f1d1d',
    'Answer each question before the timer runs out.'
  ),
  app('a4', 'Spin the Wheel', 33, '#6d28d9', 'Spin to pick a student.'),
  app('a5', 'Sight Word Bingo', 60, '#0e7490', 'Mark each word you hear.'),
];

const GLOBAL_APPS: GlobalMiniAppItem[] = [
  {
    ...app(
      'g0',
      'Classroom Noise Meter',
      90,
      '#334155',
      'Keep the bar in the green.'
    ),
    buildings: [],
  },
  {
    ...app(
      'g1',
      'Random Group Generator',
      120,
      '#0f766e',
      'Make groups in one tap.'
    ),
    buildings: [],
  },
];

const MINI_APPS_FIXTURE: MiniAppsFixture = {
  library: MINI_APPS,
  globalLibrary: GLOBAL_APPS,
};
const roster = (id: string, name: string, count: number): ClassRoster => ({
  id,
  name,
  driveFileId: null,
  studentCount: count,
  createdAt: NOW - 100 * DAY,
  students: [],
});

const ROSTERS: ClassRoster[] = [
  roster('c1', 'Period 1 Math 7', 28),
  roster('c2', 'Period 3 Math 7', 31),
  roster('c3', 'Period 6 Math 7 Advanced', 24),
];

const NO_MINI_APPS: MiniAppsFixture = { library: [], globalLibrary: [] };

const useFixtureRubrics = (initial: Rubric[]): UseRubricsResult => {
  const [rubrics, setRubrics] = useState(initial);
  return useMemo(
    () => ({
      rubrics: [...rubrics].sort((a, b) => b.updatedAt - a.updatedAt),
      loading: false,
      error: null,
      saveRubric: (rubric) => {
        setRubrics((list) => [
          { ...rubric, updatedAt: Date.now() },
          ...list.filter((r) => r.id !== rubric.id),
        ]);
        return Promise.resolve();
      },
      deleteRubric: (id) => {
        setRubrics((list) => list.filter((r) => r.id !== id));
        return Promise.resolve();
      },
      shareRubric: () => Promise.resolve('fixture-share'),
      importSharedRubric: () =>
        Promise.reject(new Error('Not on the dev page')),
    }),
    [rubrics]
  );
};

const mc = (id: string, text: string, right: string, wrong: string[]) => ({
  id,
  type: 'MC' as const,
  text,
  timeLimit: 30,
  correctAnswer: right,
  incorrectAnswers: wrong,
});

const EDITOR_QUESTIONS = [
  mc('q1', 'Which planet is closest to the sun?', 'Mercury', ['Venus', 'Mars']),
  {
    id: 'q2',
    type: 'FIB' as const,
    text: 'The capital of France is ____.',
    timeLimit: 30,
    correctAnswer: 'Paris',
    incorrectAnswers: [],
  },
  mc('q3', 'Which gas do plants take in?', 'Carbon dioxide', [
    'Oxygen',
    'Nitrogen',
  ]),
  {
    id: 'q4',
    type: 'free-response' as const,
    text: 'Explain how you solved problem 3.',
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
  },
];

const EDITOR_QUIZ: QuizData = {
  id: 'dev-library-quiz',
  title: 'Unit 1 checkpoint',
  createdAt: NOW - 20 * DAY,
  updatedAt: NOW - DAY,
  questions: EDITOR_QUESTIONS,
};

const EDITOR_BANK: QuestionBankData = {
  id: 'dev-library-bank',
  title: 'Question bank 1',
  createdAt: NOW - 20 * DAY,
  updatedAt: NOW - DAY,
  questions: EDITOR_QUESTIONS.slice(0, 3),
};

const PAGE = 'fixed inset-0 z-modal flex flex-col bg-white';

const FixtureQuizzes: React.FC<{
  tab: 'library' | 'banks';
  onTabChange: (tab: 'library' | 'banks') => void;
  initialOpen: string | null;
}> = ({ tab, onTabChange, initialOpen }) => {
  const [open, setOpen] = useState<string | null>(initialOpen);
  const backLabel =
    tab === 'banks' ? 'Back to Question banks' : 'Back to Quizzes';
  return (
    <div className="relative min-h-0 flex-1" style={{ containerType: 'size' }}>
      <QuizView
        page={{
          tab,
          onTabChange: (t) => {
            if (t === 'library' || t === 'banks') onTabChange(t);
          },
          onEdit: () => setOpen('quiz'),
          onEditBank: () => setOpen('bank'),
        }}
      />
      {open === 'quiz' && (
        <div className={PAGE}>
          <QuizEditorModal
            isOpen
            quiz={EDITOR_QUIZ}
            asPage={{ backLabel }}
            onClose={() => setOpen(null)}
            onSave={() => Promise.resolve()}
          />
        </div>
      )}
      {open === 'bank' && (
        <div className={PAGE}>
          <BankEditorModal
            isOpen
            bank={EDITOR_BANK}
            asPage={{ backLabel }}
            onClose={() => setOpen(null)}
            onSave={() => Promise.resolve()}
            aiAllowed={false}
          />
        </div>
      )}
    </div>
  );
};

const YOUTUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

const videoMeta = (
  id: string,
  title: string,
  questionCount: number,
  days: number
): VideoActivityMetadata => ({
  id,
  title,
  youtubeUrl: YOUTUBE,
  driveFileId: `drive-${id}`,
  questionCount,
  createdAt: NOW - (days + 20) * DAY,
  updatedAt: NOW - days * DAY,
});

const VIDEO_ACTIVITIES: VideoActivityMetadata[] = [
  videoMeta('va0', 'Photosynthesis: How Plants Make Food', 8, 0),
  videoMeta(
    'va1',
    'The Causes of World War I - Alliances, Militarism, Imperialism and Nationalism (Crash Course World History #36)',
    12,
    1
  ),
  videoMeta('va2', 'Fractions on a number line', 5, 3),
  videoMeta('va3', 'Plate tectonics', 6, 9),
  videoMeta('va4', 'Spanish 2: el pretérito', 10, 14),
  videoMeta('va5', 'Lab safety', 3, 30),
  videoMeta('va6', 'Poetry: figurative language', 7, 45),
];

const videoData = (meta: VideoActivityMetadata): VideoActivityData => ({
  id: meta.id,
  title: meta.title,
  youtubeUrl: meta.youtubeUrl,
  createdAt: meta.createdAt,
  updatedAt: meta.updatedAt,
  questions: Array.from({ length: meta.questionCount }, (_, i) => ({
    id: `${meta.id}-q${i}`,
    type: 'MC' as const,
    text: `Question ${i + 1} about ${meta.title}?`,
    correctAnswer: 'The right answer',
    incorrectAnswers: ['A distractor', 'Another distractor', 'One more'],
    timeLimit: 0,
    timestamp: 30 + i * 45,
  })),
});

const useFixtureVideoActivities = (
  initial: VideoActivityMetadata[]
): UseVideoActivityResult => {
  const [activities, setActivities] = useState(initial);
  return useMemo(() => {
    const save = (data: VideoActivityData): VideoActivityMetadata => ({
      id: data.id,
      title: data.title,
      youtubeUrl: data.youtubeUrl,
      driveFileId: `drive-${data.id}`,
      questionCount: data.questions.length,
      createdAt: data.createdAt,
      updatedAt: Date.now(),
    });
    return {
      activities: [...activities].sort((a, b) => b.updatedAt - a.updatedAt),
      loading: false,
      error: null,
      saveActivity: (data) => {
        const meta = save(data);
        setActivities((list) => [
          meta,
          ...list.filter((a) => a.id !== data.id),
        ]);
        return Promise.resolve(meta);
      },
      loadActivityData: (driveFileId) => {
        const meta = activities.find((a) => a.driveFileId === driveFileId);
        return meta
          ? Promise.resolve(videoData(meta))
          : Promise.reject(new Error('Not on the dev page'));
      },
      deleteActivity: (id) => {
        setActivities((list) => list.filter((a) => a.id !== id));
        return Promise.resolve();
      },
      duplicateActivity: (source) => {
        const copy = {
          ...source,
          id: crypto.randomUUID(),
          title: suggestDuplicateTitle(source.title),
          updatedAt: Date.now(),
        };
        setActivities((list) => [copy, ...list]);
        return Promise.resolve(copy);
      },
      attachSyncLinkage: () => Promise.resolve(),
      detachSyncLinkage: () => Promise.resolve(),
      pullSyncedVideoActivity: (meta) => Promise.resolve(meta),
      reorderActivities: () => Promise.resolve(),
      createTemplateSheet: () => Promise.resolve(''),
      isDriveConnected: false,
    };
  }, [activities]);
};

const wall = (
  id: string,
  title: string,
  prompt: string,
  layout: ActivityWallLayout,
  days: number,
  folderId: string | null,
  extra: Partial<ActivityWallLibraryEntry> = {}
): ActivityWallLibraryEntry => ({
  ...buildDefaultWall(),
  id,
  title,
  prompt,
  layout,
  folderId,
  createdAt: NOW - (days + 20) * DAY,
  updatedAt: NOW - days * DAY,
  ...extra,
});

const WALLS: ActivityWallLibraryEntry[] = [
  wall(
    'w0',
    'Exit ticket: what stuck today?',
    'Share one idea.',
    'wall',
    0,
    null
  ),
  wall(
    'w1',
    'Causes of World War I',
    'Post evidence for each cause.',
    'columns',
    1,
    'unit-1',
    {
      sections: [
        { id: 'm', label: 'Militarism' },
        { id: 'a', label: 'Alliances' },
        { id: 'i', label: 'Imperialism' },
        { id: 'n', label: 'Nationalism' },
      ],
    }
  ),
  wall(
    'w2',
    'Cold War timeline',
    'Add an event with its date.',
    'timeline',
    3,
    'unit-2-wk1'
  ),
  wall(
    'w3',
    'Where are you from? Map of our families',
    'Drop a pin and tell us one thing about the place.',
    'map',
    6,
    'unit-2-wk1',
    { acceptingResponses: false }
  ),
  wall(
    'w4',
    'One word for photosynthesis',
    'Type one word.',
    'wordcloud',
    9,
    'unit-2-wk2'
  ),
  wall(
    'w5',
    'Compare the three branches',
    'Fill in each box.',
    'table',
    14,
    'review',
    {
      tableRows: [
        { id: 'r1', label: 'Who' },
        { id: 'r2', label: 'Power' },
      ],
      tableCols: [
        { id: 'c1', label: 'Legislative' },
        { id: 'c2', label: 'Executive' },
        { id: 'c3', label: 'Judicial' },
      ],
    }
  ),
  wall(
    'w6',
    'Socratic seminar backchannel (Semester 2, periods 1 through 7)',
    'What questions do you still have?',
    'wall',
    30,
    null
  ),
].map((w, order) => ({ ...w, order }));

const useFixtureWalls = (
  initial: ActivityWallLibraryEntry[]
): ActivityWallsSource => {
  const [walls, setWalls] = useState(initial);
  const folders = useFixtureFolders((itemId, folderId) =>
    setWalls((list) =>
      list.map((w) => (w.id === itemId ? { ...w, folderId } : w))
    )
  );
  const library = useMemo<UseActivityWallLibraryResult>(
    () => ({
      activities: walls,
      loading: false,
      error: null,
      saveActivity: (entry) => {
        setWalls((list) =>
          list.some((w) => w.id === entry.id)
            ? list.map((w) => (w.id === entry.id ? entry : w))
            : [{ ...entry, order: -1 }, ...list]
        );
        return Promise.resolve();
      },
      deleteActivity: (id) => {
        setWalls((list) => list.filter((w) => w.id !== id));
        return Promise.resolve();
      },
      clearActivityPosts: () => Promise.resolve(),
      reorderActivities: (ids) => {
        setWalls((list) =>
          list.map((w) =>
            ids.includes(w.id) ? { ...w, order: ids.indexOf(w.id) } : w
          )
        );
        return Promise.resolve();
      },
    }),
    [walls]
  );
  return { library, folders };
};

const Page: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const empty = params.has('empty');
  const section = (params.get('section') ?? 'rubrics') as LibrarySection;
  const source = useFixtureRubrics(empty ? [] : RUBRICS);
  const writingSources = useWritingFixtures(empty);
  const projectsSources = useProjectsFixtures(empty);
  const videos = useFixtureVideoActivities(empty ? [] : VIDEO_ACTIVITIES);
  const walls = useFixtureWalls(empty ? [] : WALLS);
  return (
    <LibraryPage
      onClose={() => undefined}
      rubricsSource={source}
      writingSources={writingSources}
      projectsSources={projectsSources}
      videoActivitiesSource={videos}
      miniAppsSource={empty ? NO_MINI_APPS : MINI_APPS_FIXTURE}
      initialSection={section}
      renderQuizzes={(tab, onTabChange) => (
        <FixtureQuizzes
          tab={tab}
          onTabChange={onTabChange}
          initialOpen={params.get('open')}
        />
      )}
      activityWallsSource={walls}
    />
  );
};

export const LibraryPageDevHarness: React.FC = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dashboard = useMemo(
    () =>
      ({
        toasts,
        rosters: ROSTERS,
        updateRoster: () => Promise.resolve(),
        addToast: (message: string, type: Toast['type'] = 'info') =>
          setToasts((prev) => [
            ...prev,
            { id: String(prev.length + Date.now()), message, type },
          ]),
        isActiveBoardReadOnly: false,
        addWidget: (type: string) =>
          setToasts((prev) => [
            ...prev,
            {
              id: String(prev.length + Date.now()),
              message: `Added ${type} to the board.`,
              type: 'info',
            },
          ]),
        removeToast: (id: string) =>
          setToasts((prev) => prev.filter((t) => t.id !== id)),
      }) as unknown as DashboardContextValue,
    [toasts]
  );
  return (
    <DashboardContext.Provider value={dashboard}>
      <DialogProvider>
        <AuthProvider>
          <Page />
          <DialogContainer />
        </AuthProvider>
      </DialogProvider>
      <ToastContainer />
    </DashboardContext.Provider>
  );
};
