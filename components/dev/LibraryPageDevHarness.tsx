// DEV-only: the Library page on fixtures (/library-page-dev; ?section=flashcards, ?empty=1 for empty lists).
import React, { useMemo, useState } from 'react';
import type { FlashcardAssignment, FlashcardSet, Rubric } from '@/types';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import type { Toast } from '@/types';
import {
  LibraryPage,
  type LibrarySection,
} from '@/components/libraryPage/LibraryPage';
import { useFixtureFolders } from './libraryFixtureFolders';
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

const cardsFrom = (id: string, pairs: [string, string][]) =>
  pairs.map(([term, definition], i) => ({
    id: `${id}-c${i}`,
    term,
    definition,
  }));

const fcSet = (
  id: string,
  title: string,
  pairs: [string, string][],
  days: number,
  folderId: string | null,
  languages: [string, string] = ['en-US', 'en-US']
): FlashcardSet => ({
  id,
  title,
  termLanguage: languages[0],
  definitionLanguage: languages[1],
  cards: cardsFrom(id, pairs),
  folderId,
  createdAt: NOW - (days + 20) * DAY,
  updatedAt: NOW - days * DAY,
});

const GREETINGS: [string, string][] = [
  ['hola', 'hello'],
  ['buenos días', 'good morning'],
  ['buenas tardes', 'good afternoon'],
  ['¿Cómo te llamas?', 'What is your name?'],
  ['me llamo', 'my name is'],
  ['mucho gusto', 'nice to meet you'],
  ['adiós', 'goodbye'],
  ['hasta luego', 'see you later'],
];

const CELL: [string, string][] = [
  ['nucleus', 'Holds the cell’s DNA and controls its activities.'],
  ['mitochondria', 'Releases energy from food through cellular respiration.'],
  ['ribosome', 'Builds proteins.'],
  ['cell membrane', 'Controls what enters and leaves the cell.'],
  ['chloroplast', 'Captures light energy for photosynthesis.'],
  ['vacuole', 'Stores water and nutrients.'],
];

const FLASHCARD_SETS: FlashcardSet[] = [
  fcSet('fc0', 'Saludos y despedidas', GREETINGS, 0, 'unit-1', [
    'es-ES',
    'en-US',
  ]),
  fcSet('fc1', 'Cell Organelles', CELL, 1, null),
  fcSet(
    'fc2',
    'Unit 2 Vocabulary: En la escuela (classroom objects, subjects and school places)',
    [
      ['el lápiz', 'pencil'],
      ['la mochila', 'backpack'],
      ['la biblioteca', 'library'],
      ['las matemáticas', 'math'],
      ['el horario', 'schedule'],
    ],
    3,
    'unit-2-wk1',
    ['es-ES', 'en-US']
  ),
  fcSet(
    'fc3',
    'Constitution Amendments 1-10',
    [
      [
        '1st Amendment',
        'Freedom of religion, speech, press, assembly, petition',
      ],
      ['2nd Amendment', 'Right to bear arms'],
      ['4th Amendment', 'No unreasonable searches and seizures'],
      ['5th Amendment', 'Due process; no self-incrimination'],
    ],
    6,
    null
  ),
  fcSet(
    'fc4',
    'Sight words list C',
    [
      ['because', 'because'],
      ['friend', 'friend'],
      ['their', 'their'],
      ['would', 'would'],
    ],
    12,
    'review'
  ),
  fcSet(
    'fc5',
    'Periodic table: first 20 elements',
    [
      ['H', 'Hydrogen'],
      ['He', 'Helium'],
      ['Li', 'Lithium'],
      ['Be', 'Beryllium'],
      ['B', 'Boron'],
      ['C', 'Carbon'],
    ],
    20,
    null
  ),
  fcSet(
    'fc6',
    'Los números 1-20',
    [
      ['uno', 'one'],
      ['dos', 'two'],
    ],
    34,
    'unit-1',
    ['es-ES', 'en-US']
  ),
];

const FLASHCARD_ASSIGNMENTS: FlashcardAssignment[] = [
  {
    id: 'fca0',
    sessionId: 'fcs0',
    setId: 'fc1',
    setTitle: 'Cell Organelles',
    teacherUid: 'mock-user-id',
    kind: 'check',
    checkMode: 'test',
    periodNames: ['Period 2'],
    rosterIds: ['roster-2'],
    status: 'active',
    createdAt: NOW - 3600_000,
    updatedAt: NOW - 3600_000,
  },
  {
    id: 'fca1',
    sessionId: 'fcs1',
    setId: 'fc3',
    setTitle: 'Constitution Amendments 1-10',
    teacherUid: 'mock-user-id',
    kind: 'check',
    checkMode: 'write',
    periodNames: ['Period 4'],
    rosterIds: ['roster-4'],
    status: 'ended',
    createdAt: NOW - 5 * DAY,
    updatedAt: NOW - 4 * DAY,
    endedAt: NOW - 4 * DAY,
  },
];

const useFixtureFlashcards = (empty: boolean) => {
  const [sets, setSets] = useState(empty ? [] : FLASHCARD_SETS);
  const folders = useFixtureFolders((itemId, folderId) =>
    setSets((prev) =>
      prev.map((set) => (set.id === itemId ? { ...set, folderId } : set))
    )
  );
  return {
    sets,
    assignments: empty ? [] : FLASHCARD_ASSIGNMENTS,
    folders: empty ? { ...folders, folders: [] } : folders,
  };
};

const Page: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const empty = params.has('empty');
  const source = useFixtureRubrics(empty ? [] : RUBRICS);
  const flashcards = useFixtureFlashcards(empty);
  return (
    <LibraryPage
      onClose={() => undefined}
      rubricsSource={source}
      flashcardsSource={flashcards}
      initialSection={(params.get('section') as LibrarySection) ?? undefined}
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
        removeToast: (id: string) =>
          setToasts((prev) => prev.filter((t) => t.id !== id)),
        rosters: [],
        updateRoster: () => Promise.resolve(),
        updateWidget: () => undefined,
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
