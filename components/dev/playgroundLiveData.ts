// Sample data under a Playground working widget, so its own buttons reach every view: Monitor, Results, Grader, rubric, editor.

import type React from 'react';
import { Timestamp } from 'firebase/firestore';
import type {
  ClassRoster,
  GlobalFeature,
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizQuestion,
  QuizResponse,
  QuizSessionStatus,
  WidgetType,
} from '@/types';
import { toPublicQuestion } from '@/hooks/useQuizSession';
import { makeQuizMonitorRoster, makeQuizSession } from './sessionViewsMocks';
import { WRITING_SAMPLE_RUBRIC } from './widgetGrader/fixtures/writingSamples';
import { HARNESS_UID, userPath } from './widgetGrader/fixtures/types';
import { writingLiveData } from './playgroundWritingLiveData';
import { videoLiveData } from './playgroundLiveVideo';
import { miniAppLiveData } from './playgroundMiniAppLiveData';
import {
  SAMPLE_COMMENTS,
  SAMPLE_LIKES,
  TYPICAL_WALLS,
} from './widgetGrader/fixtures/activityWallSamples';
import { mirrorSessionFromEntry } from '@/utils/activityWallNormalize';
import { flashcardsLiveData } from './playgroundFlashcardsLiveData';
import { glLiveData } from './playgroundGlLiveData';

type Docs = Record<string, Record<string, unknown>>;

export interface LiveData {
  /** Firestore docs by path, seeded into the page's offline cache. */
  firestoreDocs: Docs;
  /** Drive file content by file id, served to Drive reads. */
  driveFiles: Record<string, unknown>;
  /** Classes on the page's board, so responses show student names. */
  rosters: ClassRoster[];
  /** Wraps the board in a provider the sample data needs. */
  Wrapper?: React.FC<{ children: React.ReactNode }>;
  /** Preview features an admin sees that open the widget's views. */
  features?: GlobalFeature[];
  /** Widget settings that start it where its buttons show, over the fixture's. */
  config?: Record<string, unknown>;
  /** The auth-bypass harness's local mock Drive, which reads files from localStorage keys with this prefix. */
  bypassDrivePrefix?: string;
}

const NOW = Date.now();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

interface SampleQuiz {
  title: string;
  /** [question, right answer, wrong answers]; no wrong answers makes it fill in the blank. */
  items: [string, string, string[]][];
  written: string;
  /** Sample written answers, cycled through the class. */
  answers: string[];
}

// The Typical fixture's library, in its order (fixtures/assignmentLibraries.ts); the first four are assigned.
const QUIZZES: SampleQuiz[] = [
  {
    title: 'Cell Structure Check',
    items: [
      [
        'Which part of the cell holds its DNA?',
        'Nucleus',
        ['Ribosome', 'Vacuole', 'Cell wall'],
      ],
      [
        'Which organelle makes energy for the cell?',
        'Mitochondria',
        ['Golgi body', 'Lysosome', 'Chloroplast'],
      ],
      [
        'Which structure do plant cells have that animal cells do not?',
        'Cell wall',
        ['Cell membrane', 'Nucleus', 'Cytoplasm'],
      ],
      ['The jelly-like fluid inside a cell is called ____.', 'cytoplasm', []],
      [
        'Which part controls what enters and leaves the cell?',
        'Cell membrane',
        ['Nucleus', 'Vacuole', 'Ribosome'],
      ],
    ],
    written: 'Explain how a plant cell is different from an animal cell.',
    answers: [
      'A plant cell has a cell wall and chloroplasts. An animal cell has neither, so it can change shape.',
      'Plant cells have a big vacuole for water. Animal cells have small ones.',
      'Plants make food with chloroplasts and animals do not.',
      'They both have a nucleus and a membrane but plants have a wall too.',
    ],
  },
  {
    title: 'Fractions Review',
    items: [
      ['What is 1/2 + 1/4?', '3/4', ['1/4', '2/6', '1/8']],
      ['Simplify 4/8 to lowest terms.', '1/2', []],
      ['Which fraction is greater than 2/3?', '3/4', ['1/2', '3/5', '5/8']],
      ['What is 2/5 of 20?', '8', ['4', '10', '5']],
      ['Write 0.25 as a fraction in lowest terms.', '1/4', []],
      ['What is 5/6 - 1/3?', '1/2', ['4/3', '2/3', '1/6']],
    ],
    written: 'Explain how you know 2/4 and 1/2 are equal.',
    answers: [
      'If you shade 2 of 4 parts it covers the same space as 1 of 2 parts.',
      'You can divide the top and bottom of 2/4 by 2 and get 1/2.',
      'Both are half of the whole.',
      '2 is half of 4 and 1 is half of 2, so they are the same amount.',
    ],
  },
  {
    title: 'Plate Tectonics Exit Ticket',
    items: [
      [
        'What forms where two plates pull apart?',
        'A rift valley',
        ['A trench', 'A mountain range', 'A volcano chain'],
      ],
      [
        'What kind of boundary formed the Himalayas?',
        'Convergent',
        ['Divergent', 'Transform', 'Hot spot'],
      ],
      ['The layer the plates float on is the ____.', 'mantle', []],
      [
        'The San Andreas Fault is which kind of boundary?',
        'Transform',
        ['Convergent', 'Divergent', 'Subduction'],
      ],
    ],
    written:
      'Describe what happens when an ocean plate meets a continental plate.',
    answers: [
      'The heavier ocean plate sinks under the continent. That makes a trench and volcanoes.',
      'The ocean plate goes under and melts, so magma rises.',
      'They push together and make mountains and earthquakes.',
      'One plate subducts under the other plate.',
    ],
  },
  {
    title: 'Forces and Motion Unit Test',
    items: [
      ['What is the unit of force?', 'Newton', ['Joule', 'Watt', 'Kilogram']],
      [
        'A ball rolls to a stop on grass. Which force slows it down?',
        'Friction',
        ['Gravity', 'Magnetism', 'Tension'],
      ],
      ['Speed is distance divided by ____.', 'time', []],
      [
        'Which object has the most inertia?',
        'A loaded truck',
        ['A bicycle', 'A soccer ball', 'A paper cup'],
      ],
      [
        'Balanced forces on a moving object make it',
        'Keep moving at the same speed',
        ['Speed up', 'Slow down', 'Stop at once'],
      ],
    ],
    written:
      "Use Newton's second law to explain why a full cart is harder to push.",
    answers: [
      'A full cart has more mass. F = ma, so the same push gives it less acceleration.',
      'More mass needs more force to speed up the same amount.',
      'It is heavier so you have to push harder.',
      'The force has to be bigger when the mass is bigger to get the same acceleration.',
    ],
  },
  {
    title: 'Water Cycle Quiz',
    items: [
      [
        'What is it called when water vapor turns into liquid?',
        'Condensation',
        ['Evaporation', 'Precipitation', 'Runoff'],
      ],
      ['Water falling as rain or snow is ____.', 'precipitation', []],
      [
        'What powers the water cycle?',
        'The sun',
        ['The moon', 'Wind', 'Gravity alone'],
      ],
    ],
    written: 'Trace one drop of water through the water cycle.',
    answers: [
      'It evaporates from the lake, condenses in a cloud and falls as rain.',
    ],
  },
  {
    title: 'Civil War Causes',
    items: [
      [
        'Which 1854 law let territories vote on slavery?',
        'Kansas-Nebraska Act',
        ['Missouri Compromise', 'Homestead Act', 'Fugitive Slave Act'],
      ],
      ['The first shots were fired at Fort ____.', 'Sumter', []],
      [
        'Who was elected president in 1860?',
        'Abraham Lincoln',
        ['Stephen Douglas', 'James Buchanan', 'Jefferson Davis'],
      ],
    ],
    written: 'Choose one cause of the Civil War and explain its effect.',
    answers: [
      'The Kansas-Nebraska Act led to fighting in Kansas over slavery.',
    ],
  },
  {
    title: 'Spanish II: La comida',
    items: [
      [
        '¿Cómo se dice "apple" en español?',
        'la manzana',
        ['la naranja', 'el pan', 'la leche'],
      ],
      ['Yo ____ (comer) arroz con pollo.', 'como', []],
      [
        '¿Qué bebida es caliente?',
        'el café',
        ['el jugo', 'el agua fría', 'el refresco'],
      ],
    ],
    written: 'Describe tu comida favorita en tres oraciones.',
    answers: [
      'Mi comida favorita es la pizza. Tiene queso y tomate. La como los viernes.',
    ],
  },
];

const RUBRIC_POINTS = WRITING_SAMPLE_RUBRIC.criteria.reduce(
  (sum, c) => sum + Math.max(...c.levels.map((l) => l.points)),
  0
);
const WRITTEN_ID = 'w1';

const questionsOf = (q: SampleQuiz): QuizQuestion[] => [
  ...q.items.map(
    ([text, correctAnswer, incorrectAnswers], n): QuizQuestion => ({
      id: `q${n + 1}`,
      type: incorrectAnswers.length ? 'MC' : 'FIB',
      text,
      timeLimit: 0,
      correctAnswer,
      incorrectAnswers,
      points: 1,
    })
  ),
  {
    id: WRITTEN_ID,
    type: 'free-response',
    text: q.written,
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
    points: RUBRIC_POINTS,
    rubricSnapshot: WRITING_SAMPLE_RUBRIC,
  },
];

const quizData = (q: SampleQuiz, i: number): QuizData => ({
  id: `fx-quiz-${i}`,
  title: q.title,
  questions: questionsOf(q),
  createdAt: NOW - (i + 30) * DAY,
  updatedAt: NOW - (i + 2) * DAY,
});

type Progress = 'done' | 'working' | 'hand' | 'joined';

/** Who is where in each assignment: Live ones have students still working. */
const CLASS_STATE: Record<QuizSessionStatus, Progress[]> = {
  active: [
    'done',
    'done',
    'done',
    'done',
    'done',
    'done',
    'done',
    'working',
    'hand',
    'joined',
  ],
  paused: ['done', 'done', 'done', 'done', 'working', 'working', 'joined'],
  ended: Array<Progress>(12).fill('done'),
  waiting: [],
};

// A student who gets each question right or not, so scores spread out.
const isRight = (student: number, question: number): boolean =>
  (student * 7 + question * 3) % 10 < 7 - (student % 3);

const responses = (
  q: SampleQuiz,
  questions: QuizQuestion[],
  status: QuizSessionStatus,
  roster: ClassRoster
): Record<string, Record<string, unknown>> => {
  const out: Record<string, Record<string, unknown>> = {};
  const auto = questions.filter((x) => x.type !== 'free-response');
  CLASS_STATE[status].forEach((state, s) => {
    const student = roster.students[s];
    const pin = student.pin ?? String(1001 + s);
    const key = `pin-Period 3-${pin}`;
    const joinedAt = NOW - (40 - s) * MIN;
    const answered =
      state === 'done'
        ? questions
        : state === 'joined'
          ? []
          : auto.slice(0, 2 + (s % 2));
    const answers = answered.map((x, n) => ({
      questionId: x.id,
      answer:
        x.type === 'free-response'
          ? q.answers[s % q.answers.length]
          : isRight(s, n)
            ? x.correctAnswer
            : (x.incorrectAnswers[s % Math.max(1, x.incorrectAnswers.length)] ??
              'not sure'),
      answeredAt: joinedAt + (n + 1) * 2 * MIN,
    }));
    // The first few written answers are graded; the rest wait in the grader.
    const graded = state === 'done' && s % 3 === 0;
    const response: Omit<QuizResponse, '_responseKey'> = {
      studentUid: key,
      pin,
      joinedAt,
      status:
        state === 'done'
          ? 'completed'
          : state === 'joined'
            ? 'joined'
            : 'in-progress',
      answers,
      score: null,
      submittedAt: state === 'done' ? joinedAt + 20 * MIN : null,
      classPeriod: 'Period 3',
      ...(state === 'done' ? { completedAttempts: 1 } : {}),
      ...(s === 2 ? { tabSwitchWarnings: 2 } : {}),
      ...(graded
        ? {
            grading: {
              [WRITTEN_ID]: {
                pointsAwarded: RUBRIC_POINTS - (s % 4),
                gradedBy: 'teacher',
                gradedAt: NOW - 5 * MIN,
              },
            },
          }
        : {}),
    };
    out[key] = {
      ...response,
      ...(state === 'hand'
        ? { handRaisedAt: Timestamp.fromMillis(NOW - 2 * MIN) }
        : {}),
    };
  });
  return out;
};

const ASSIGNED_STATUS: QuizSessionStatus[] = [
  'active',
  'active',
  'paused',
  'ended',
];

const quizLiveData = (): LiveData => {
  const roster = makeQuizMonitorRoster();
  const firestoreDocs: Docs = {};
  const driveFiles: Record<string, unknown> = {};
  QUIZZES.forEach((sample, i) => {
    const quiz = quizData(sample, i);
    const driveFileId = `drive-fx-quiz-${i}`;
    driveFiles[driveFileId] = quiz;
    const meta: QuizMetadata = {
      id: quiz.id,
      title: quiz.title,
      driveFileId,
      questionCount: quiz.questions.length,
      createdAt: quiz.createdAt,
      updatedAt: quiz.updatedAt,
    };
    firestoreDocs[userPath(`quizzes/${quiz.id}`)] = { ...meta };
    const status = ASSIGNED_STATUS[i];
    if (!status) return;
    const id = `fx-qa-${i}`;
    const code = `QZ${String(100 + i)}`;
    firestoreDocs[`quiz_sessions/${id}`] = {
      ...makeQuizSession(status),
      id,
      assignmentId: id,
      quizId: quiz.id,
      quizTitle: quiz.title,
      teacherUid: HARNESS_UID,
      code,
      totalQuestions: quiz.questions.length,
      publicQuestions: quiz.questions.map((x) => toPublicQuestion(x)),
      periodNames: ['Period 3'],
      startedAt: NOW - 45 * MIN,
      endedAt: status === 'ended' ? NOW - 2 * DAY : null,
    };
    const assignment: QuizAssignment = {
      id,
      quizId: quiz.id,
      quizTitle: quiz.title,
      quizDriveFileId: driveFileId,
      periodNames: ['Period 3'],
      teacherUid: HARNESS_UID,
      code,
      sessionMode: 'student',
      sessionOptions: {},
      status:
        status === 'ended'
          ? 'inactive'
          : status === 'paused'
            ? 'paused'
            : 'active',
      createdAt: NOW - (i + 1) * DAY,
      updatedAt: NOW - (i + 1) * 3_600_000,
    };
    firestoreDocs[userPath(`quiz_assignments/${id}`)] = { ...assignment };
    for (const [key, r] of Object.entries(
      responses(sample, quiz.questions, status, roster)
    ))
      firestoreDocs[`quiz_sessions/${id}/responses/${key}`] = r;
  });
  return {
    firestoreDocs,
    driveFiles,
    rosters: [roster],
    bypassDrivePrefix: 'mock_quiz_drive',
  };
};

// The photosynthesis wall already has a public gallery link, so Share shows a live link.
const SHARED_WALL = 'wall-1';
const WALL_SHARE_ID = 'fx-wall-share';

const activityWallLiveData = (): LiveData => {
  const firestoreDocs: Docs = {};
  for (const { entry } of TYPICAL_WALLS) {
    const session = mirrorSessionFromEntry(entry, HARNESS_UID);
    const shared = entry.id === SHARED_WALL;
    firestoreDocs[`activity_wall_sessions/${session.id}`] = {
      ...session,
      ...(shared ? { publiclyShared: true, latestShareId: WALL_SHARE_ID } : {}),
    };
    if (!shared) continue;
    firestoreDocs[`shared_activity_walls/${WALL_SHARE_ID}`] = {
      id: WALL_SHARE_ID,
      sessionId: session.id,
      originalAuthor: HARNESS_UID,
      title: entry.title,
      prompt: entry.prompt,
      mode: entry.mode,
      identificationMode: entry.identificationMode,
      allowComments: true,
      allowCommentResponses: true,
      allowLikes: true,
      expiresAt: null,
      createdAt: NOW - 2 * DAY,
    };
    for (const [postId, count] of SAMPLE_LIKES)
      for (let n = 0; n < count; n++) {
        const id = `${postId}__s${n}`;
        firestoreDocs[`activity_wall_sessions/${session.id}/likes/${id}`] = {
          id,
          submissionId: postId,
          authorUid: `s${n}`,
          createdAt: NOW - (n + 5) * MIN,
        };
      }
    for (const c of SAMPLE_COMMENTS)
      firestoreDocs[`activity_wall_sessions/${session.id}/comments/${c.id}`] = {
        ...c,
      };
  }
  return { firestoreDocs, driveFiles: {}, rosters: [] };
};

const LIVE_DATA: Partial<Record<WidgetType, () => LiveData>> = {
  quiz: quizLiveData,
  writing: () => ({
    ...writingLiveData(),
    driveFiles: {},
    features: ['assignment-page', 'quiz-live-view', 'writing-peer-review'],
  }),
  'video-activity': videoLiveData,
  miniApp: miniAppLiveData,
  'activity-wall': activityWallLiveData,
  flashcards: flashcardsLiveData,
  'guided-learning': glLiveData,
};

/** The sample data a widget's own buttons need, or null when the fixture alone covers it. */
export const liveDataFor = (type: WidgetType): LiveData | null =>
  LIVE_DATA[type]?.() ?? null;
