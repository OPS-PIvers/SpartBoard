// Sample libraries and open assignments for the Quiz and Video Activity fixtures, so Typical never shows an empty library.

import type {
  QuizAssignment,
  QuizMetadata,
  VideoActivityAssignment,
  VideoActivityMetadata,
} from '@/types';
import { userPath, HARNESS_UID } from './types';
import { STRESS, range } from './stress';

type Docs = Record<string, Record<string, unknown>>;

const T0 = Date.UTC(2026, 8, 29, 14, 0);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PERIODS = [
  ['Period 1'],
  ['Period 3'],
  ['Period 1', 'Period 3'],
  ['Period 5'],
];

const docs = <T extends { id: string }>(collection: string, items: T[]): Docs =>
  Object.fromEntries(
    items.map((item) => [userPath(`${collection}/${item.id}`), { ...item }])
  );

const QUIZ_TITLES: [string, number][] = [
  ['Cell Structure Check', 6],
  ['Fractions Review', 12],
  ['Plate Tectonics Exit Ticket', 5],
  ['Forces and Motion Unit Test', 24],
  ['Water Cycle Quiz', 10],
  ['Civil War Causes', 15],
  ['Spanish II: La comida', 20],
];

const quiz = (title: string, count: number, i: number): QuizMetadata => ({
  id: `fx-quiz-${i}`,
  title,
  driveFileId: `drive-fx-quiz-${i}`,
  questionCount: count,
  createdAt: T0 - i * DAY,
  updatedAt: T0 - i * DAY,
});

const quizAssignment = (q: QuizMetadata, i: number): QuizAssignment => ({
  id: `fx-qa-${i}`,
  quizId: q.id,
  quizTitle: q.title,
  quizDriveFileId: q.driveFileId,
  periodNames: PERIODS[i % PERIODS.length],
  teacherUid: HARNESS_UID,
  code: `QZ${String(100 + i)}`,
  sessionMode: 'student',
  sessionOptions: {},
  status: i === 3 ? 'paused' : 'active',
  createdAt: T0 - i * 5 * HOUR,
  updatedAt: T0 - i * 5 * HOUR,
});

const QUIZZES = QUIZ_TITLES.map(([title, count], i) => quiz(title, count, i));

/** Seven quizzes, four of them assigned. */
export const QUIZ_TYPICAL_DOCS: Docs = {
  ...docs('quizzes', QUIZZES),
  ...docs('quiz_assignments', QUIZZES.slice(0, 4).map(quizAssignment)),
};

const STRESS_QUIZZES = range(STRESS.itemCount, (i) =>
  quiz(i % 2 === 0 ? STRESS.title : STRESS.word, i === 0 ? 250 : 5 + i, i)
);

export const QUIZ_STRESS_DOCS: Docs = {
  ...docs('quizzes', STRESS_QUIZZES),
  ...docs('quiz_assignments', STRESS_QUIZZES.map(quizAssignment)),
};

const VIDEO_TITLES: [string, number][] = [
  ['The Water Cycle', 5],
  ['How Cells Divide', 8],
  ['Newton’s Laws in Sports', 6],
  ['Types of Volcanoes', 4],
  ['The Rock Cycle', 7],
  ['Weather vs. Climate', 5],
];

const YOUTUBE = 'https://www.youtube.com/watch?v=al-do-HGuIk';

const activity = (
  title: string,
  count: number,
  i: number
): VideoActivityMetadata => ({
  id: `fx-va-${i}`,
  title,
  youtubeUrl: YOUTUBE,
  driveFileId: `drive-fx-va-${i}`,
  questionCount: count,
  createdAt: T0 - i * DAY,
  updatedAt: T0 - i * DAY,
});

const videoAssignment = (
  a: VideoActivityMetadata,
  i: number
): VideoActivityAssignment => ({
  id: `fx-vaa-${i}`,
  activityId: a.id,
  activityTitle: a.title,
  activityDriveFileId: a.driveFileId,
  periodNames: PERIODS[i % PERIODS.length],
  teacherUid: HARNESS_UID,
  sessionSettings: {
    autoPlay: false,
    requireCorrectAnswer: true,
    allowSkipping: false,
  },
  status: 'active',
  createdAt: T0 - i * 5 * HOUR,
  updatedAt: T0 - i * 5 * HOUR,
});

const ACTIVITIES = VIDEO_TITLES.map(([title, count], i) =>
  activity(title, count, i)
);

/** Six video activities, three of them assigned. */
export const VIDEO_TYPICAL_DOCS: Docs = {
  ...docs('video_activities', ACTIVITIES),
  ...docs(
    'video_activity_assignments',
    ACTIVITIES.slice(0, 3).map(videoAssignment)
  ),
};

const STRESS_ACTIVITIES = range(STRESS.itemCount, (i) =>
  activity(i % 2 === 0 ? STRESS.title : STRESS.word, i === 0 ? 80 : 3 + i, i)
);

export const VIDEO_STRESS_DOCS: Docs = {
  ...docs('video_activities', STRESS_ACTIVITIES),
  ...docs('video_activity_assignments', STRESS_ACTIVITIES.map(videoAssignment)),
};
