// DEV-only: the Library page on fixture rubrics and walls (/library-page-dev, ?empty=1 for none).
import React, { useMemo, useState } from 'react';
import type {
  ActivityWallLayout,
  ActivityWallLibraryEntry,
  Rubric,
} from '@/types';
import type { UseActivityWallLibraryResult } from '@/hooks/useActivityWallLibrary';
import type { ActivityWallsSource } from '@/components/libraryPage/ActivityWallsSection';
import { buildDefaultWall } from '@/utils/activityWallNormalize';
import { useFixtureFolders } from './fixtureFolders';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import type { Toast } from '@/types';
import { LibraryPage } from '@/components/libraryPage/LibraryPage';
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
  const empty = new URLSearchParams(window.location.search).has('empty');
  const source = useFixtureRubrics(empty ? [] : RUBRICS);
  const walls = useFixtureWalls(empty ? [] : WALLS);
  return (
    <LibraryPage
      onClose={() => undefined}
      rubricsSource={source}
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
