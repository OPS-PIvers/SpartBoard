// Flashcards sample library, assignments and class progress, so the Playground's live widget reaches every teacher view.

import type {
  ClassRoster,
  FlashcardAssignment,
  FlashcardCard,
  FlashcardSession,
  FlashcardSet,
} from '@/types';
import type { FlashcardResultRecord } from '@/utils/flashcardResults';
import { speakCardsFor } from '@/components/widgets/Flashcards/utils/flashcardAssign';
import {
  SET as FOOD_SET,
  SPEAK_STAMP,
  checkResults,
  studyResults,
} from './flashcardSampleData';
import {
  PERIOD_1,
  PERIOD_1_STUDENTS,
  PERIOD_3,
  PERIOD_3_STUDENTS,
  type MockStudent,
} from './playgroundClassMocks';
import { HARNESS_UID, userPath } from './widgetGrader/fixtures/types';
import type { LiveData } from './playgroundLiveData';

type Docs = Record<string, Record<string, unknown>>;

const NOW = Date.now();
const MIN = 60_000;
const DAY = 86_400_000;
// Library dates match the Typical fixture, so the library face stays the same.
const T0 = Date.UTC(2026, 8, 1, 14, 0);

const cardsOf = (id: string, pairs: [string, string][]): FlashcardCard[] =>
  pairs.map(([term, definition], c) => ({
    id: `${id}-card-${c}`,
    term,
    definition,
  }));

const englishSet = (
  id: string,
  title: string,
  i: number,
  pairs: [string, string][]
): FlashcardSet => ({
  id,
  title,
  description: '',
  termLanguage: 'en-US',
  definitionLanguage: 'en-US',
  cards: cardsOf(id, pairs),
  folderId: null,
  createdAt: T0 - i * DAY,
  updatedAt: T0 - i * DAY,
});

// The Typical fixture's four sets, by the same ids, with real cards.
const SETS: FlashcardSet[] = [
  englishSet('set-0', 'Cell parts', 0, [
    ['Nucleus', 'Holds the cell’s DNA and controls its activities'],
    ['Mitochondria', 'Releases energy from food for the cell'],
    ['Cell membrane', 'Controls what enters and leaves the cell'],
    ['Cell wall', 'Stiff outer layer that supports a plant cell'],
    ['Chloroplast', 'Uses sunlight to make food in plant cells'],
    ['Vacuole', 'Stores water and nutrients'],
    ['Ribosome', 'Builds proteins'],
    ['Cytoplasm', 'Jelly-like fluid that fills the cell'],
  ]),
  { ...FOOD_SET, id: 'set-1', title: 'Spanish: food', createdAt: T0 - DAY },
  englishSet('set-2', 'Fractions vocabulary', 2, [
    ['Numerator', 'The top number of a fraction'],
    ['Denominator', 'The bottom number of a fraction'],
    ['Equivalent fractions', 'Fractions that name the same amount'],
    ['Simplest form', 'Numerator and denominator share no factor but 1'],
    ['Mixed number', 'A whole number and a fraction together'],
    [
      'Improper fraction',
      'Numerator is greater than or equal to the denominator',
    ],
    ['Unit fraction', 'A fraction with a numerator of 1'],
    ['Common denominator', 'A denominator two fractions share'],
    ['Reciprocal', 'A fraction flipped, so the product is 1'],
    ['Like fractions', 'Fractions with the same denominator'],
    ['Benchmark fraction', 'A familiar fraction such as 1/2 used to compare'],
  ]),
  englishSet('set-3', 'Civil War dates', 3, [
    ['1860', 'Abraham Lincoln is elected president'],
    ['April 12, 1861', 'Confederates fire on Fort Sumter'],
    ['July 21, 1861', 'First Battle of Bull Run'],
    ['September 17, 1862', 'Battle of Antietam'],
    ['January 1, 1863', 'Emancipation Proclamation takes effect'],
    ['July 1-3, 1863', 'Battle of Gettysburg'],
    ['July 4, 1863', 'Vicksburg surrenders to Grant'],
    ['November 19, 1863', 'Lincoln gives the Gettysburg Address'],
    ['September 2, 1864', 'Sherman captures Atlanta'],
    ['November 1864', 'Lincoln is reelected'],
    ['April 9, 1865', 'Lee surrenders at Appomattox Court House'],
    ['April 14, 1865', 'Lincoln is shot at Ford’s Theatre'],
    ['December 6, 1865', 'The 13th Amendment is ratified'],
    ['1861', 'Eleven Southern states have left the Union'],
  ]),
];
const SPANISH = SETS[1];

const studentsOf = (list: MockStudent[], classId: string) =>
  list.map((s) => ({ uid: s.uid, classId }));
// Period 3 first, so each class has students in every state.
const CLASS = [
  ...studentsOf(PERIOD_3_STUDENTS, PERIOD_3.id),
  ...studentsOf(PERIOD_1_STUDENTS, PERIOD_1.id),
];
const CLASS_IDS = [PERIOD_1.id, PERIOD_3.id];
const PERIOD_NAMES = [PERIOD_1.name, PERIOD_3.name];

const session = (
  id: string,
  fields: Partial<FlashcardSession> &
    Pick<FlashcardSession, 'kind' | 'title' | 'createdAt'>
): FlashcardSession => ({
  id,
  teacherUid: HARNESS_UID,
  setId: SPANISH.id,
  termLanguage: SPANISH.termLanguage,
  definitionLanguage: SPANISH.definitionLanguage,
  cards: SPANISH.cards,
  classIds: CLASS_IDS,
  classId: CLASS_IDS[0],
  periodNames: PERIOD_NAMES,
  status: 'active',
  ...fields,
});

const assignmentFor = (s: FlashcardSession): FlashcardAssignment => ({
  id: s.id,
  sessionId: s.id,
  setId: s.setId,
  setTitle: s.title,
  teacherUid: HARNESS_UID,
  kind: s.kind,
  ...(s.checkMode ? { checkMode: s.checkMode } : {}),
  ...(s.rules ? { rules: s.rules } : {}),
  ...(s.scoreVisibility ? { scoreVisibility: s.scoreVisibility } : {}),
  status: s.status,
  createdAt: s.createdAt,
  updatedAt: s.endedAt ?? s.createdAt,
  ...(s.endedAt ? { endedAt: s.endedAt } : {}),
  archivedAt: null,
  classIds: s.classIds,
  periodNames: s.periodNames,
  ...(s.dueAt ? { dueAt: s.dueAt } : {}),
});

const CHECK_RULES: FlashcardSession['rules'] = {
  attemptLimit: 2,
  sessionOptions: {
    handRaiseEnabled: true,
    tabWarningsEnabled: true,
    timeLimitMinutes: 20,
  },
};
const CHECK_SETTINGS: FlashcardSession['lockedSettings'] = {
  showFirst: 'term',
  shuffle: true,
  favoritesOnly: false,
  hideMastered: false,
  strict: false,
  testTypes: ['fib'],
  testCount: 'all',
};

// A live Check, a Study set with Speak, and last week's Check that has ended.
const SESSIONS: [FlashcardSession, FlashcardResultRecord[]][] = [
  [
    session('fc-live-check', {
      kind: 'check',
      title: 'Food and drink check',
      checkMode: 'write',
      lockedSettings: CHECK_SETTINGS,
      rules: CHECK_RULES,
      scoreVisibility: 'score-responses-and-answers',
      dueAt: NOW + 2 * DAY,
      createdAt: NOW - 45 * MIN,
    }),
    checkResults(CLASS),
  ],
  [
    session('fc-live-study', {
      kind: 'study',
      title: 'Spanish: food',
      missedCards: true,
      studySettings: {
        showFirst: 'term',
        shuffle: true,
        strict: false,
        testTypes: ['mc', 'fib'],
        locked: false,
      },
      ...(SPEAK_STAMP ? { speak: SPEAK_STAMP } : {}),
      cards: speakCardsFor(SPANISH.cards, SPEAK_STAMP),
      dueAt: NOW + 5 * DAY,
      createdAt: NOW - 3 * DAY,
    }),
    studyResults(CLASS),
  ],
  [
    session('fc-live-ended', {
      kind: 'check',
      title: 'Food words quiz',
      checkMode: 'write',
      lockedSettings: CHECK_SETTINGS,
      rules: CHECK_RULES,
      status: 'ended',
      createdAt: NOW - 9 * DAY,
      endedAt: NOW - 7 * DAY,
    }),
    // Everyone who took it has submitted.
    checkResults(CLASS).filter((r) => typeof r.submittedAt === 'number'),
  ],
];

const rosterOf = (
  meta: { id: string; name: string },
  students: MockStudent[]
): ClassRoster => ({
  id: `roster-${meta.id}`,
  name: meta.name,
  driveFileId: null,
  studentCount: students.length,
  createdAt: T0,
  origin: 'classlink',
  classlinkClassId: meta.id,
  students: students.map((s, i) => ({
    id: s.uid,
    firstName: s.givenName,
    lastName: s.familyName,
    pin: String(2001 + i),
  })),
});

export const flashcardsLiveData = (): LiveData => {
  const firestoreDocs: Docs = {};
  for (const set of SETS)
    firestoreDocs[userPath(`flashcard_sets/${set.id}`)] = { ...set };
  for (const [s, results] of SESSIONS) {
    firestoreDocs[`flashcard_sessions/${s.id}`] = { ...s };
    firestoreDocs[userPath(`flashcard_assignments/${s.id}`)] = {
      ...assignmentFor(s),
    };
    for (const { studentUid, ...progress } of results)
      firestoreDocs[`flashcard_sessions/${s.id}/progress/${studentUid}`] = {
        ...progress,
      };
  }
  return {
    firestoreDocs,
    driveFiles: {},
    rosters: [
      rosterOf(PERIOD_1, PERIOD_1_STUDENTS),
      rosterOf(PERIOD_3, PERIOD_3_STUDENTS),
    ],
  };
};
