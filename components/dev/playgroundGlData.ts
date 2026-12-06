// A full Guided Learning activity, its assignment and a class's answers, for the Playground's Guided Learning views.

import type {
  GuidedLearningAssignment,
  GuidedLearningResponse,
  GuidedLearningSet,
  GuidedLearningSetMetadata,
  GuidedLearningStep,
} from '@/types';
import { toPublicStep } from '@/utils/guidedLearningPublicStep';
import {
  PERIOD_1,
  PERIOD_1_STUDENTS,
  type MockStudent,
} from './playgroundClassMocks';

const NOW = Date.now();
// Library dates are fixed so the widget grader's reload check sees the same face.
const SAVED = Date.UTC(2026, 8, 29, 14, 0);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const slide = (sky: string, ground: string, label: string, extra: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<rect width="1600" height="900" fill="${sky}"/>
<circle cx="1320" cy="170" r="90" fill="#fde047"/>
<path d="M0 620 C 300 540 520 600 800 560 S 1300 500 1600 580 L1600 900 L0 900 Z" fill="${ground}"/>
<path d="M0 760 C 380 720 700 780 1000 740 S 1400 700 1600 740 L1600 900 L0 900 Z" fill="#0369a1"/>
${extra}
<text x="64" y="112" font-family="Arial, sans-serif" font-size="64" font-weight="700" fill="#0f172a">${label}</text>
</svg>`
  )}`;

const CLOUD =
  '<g fill="#ffffff"><ellipse cx="520" cy="230" rx="150" ry="60"/><ellipse cx="610" cy="200" rx="110" ry="70"/><ellipse cx="430" cy="215" rx="90" ry="50"/></g>';
const RAIN =
  '<g stroke="#2563eb" stroke-width="8" stroke-linecap="round"><line x1="460" y1="320" x2="440" y2="380"/><line x1="530" y1="320" x2="510" y2="380"/><line x1="600" y1="320" x2="580" y2="380"/></g>';
const VAPOR =
  '<g fill="none" stroke="#94a3b8" stroke-width="10" stroke-linecap="round"><path d="M900 720 q 30 -60 0 -120 q -30 -60 0 -120"/><path d="M1000 720 q 30 -60 0 -120 q -30 -60 0 -120"/></g>';

export const GL_SLIDES = [
  slide('#bae6fd', '#4d7c0f', 'The water cycle', CLOUD + RAIN + VAPOR),
  slide('#e0f2fe', '#65a30d', 'Evaporation', VAPOR),
  slide('#cbd5e1', '#3f6212', 'Condensation', CLOUD),
  slide('#94a3b8', '#365314', 'Precipitation', CLOUD + RAIN),
];

export const GL_STEPS: GuidedLearningStep[] = [
  {
    id: 'sun',
    xPct: 82,
    yPct: 19,
    imageIndex: 0,
    label: 'The sun powers the cycle',
    text: 'Energy from the sun keeps water moving between the land, the sea and the sky.',
    interactionType: 'tooltip',
    region: { shape: 'ellipse', wPct: 14, hPct: 24 },
    calloutTone: 'light',
  },
  {
    id: 'ocean',
    xPct: 50,
    yPct: 88,
    imageIndex: 0,
    label: 'Most water is in the ocean',
    text: 'About 97 percent of Earth’s water is salt water in the oceans.',
    interactionType: 'tooltip',
    region: { shape: 'rect', wPct: 60, hPct: 14, cornerPct: 10 },
  },
  {
    id: 'vapor',
    xPct: 60,
    yPct: 66,
    imageIndex: 1,
    label: 'Water rises as vapor',
    text: 'Warm water evaporates. The vapor is invisible, but it carries the water up into the air.',
    interactionType: 'spotlight',
    spotlightRadius: 16,
  },
  {
    id: 'q-evaporate',
    xPct: 50,
    yPct: 50,
    imageIndex: 1,
    interactionType: 'question',
    question: {
      type: 'multiple-choice',
      text: 'What turns liquid water into vapor?',
      choices: ['Heat from the sun', 'Wind', 'Gravity', 'Moonlight'],
      correctAnswer: 'Heat from the sun',
    },
  },
  {
    id: 'cloud',
    xPct: 33,
    yPct: 24,
    imageIndex: 2,
    label: 'Vapor cools into clouds',
    text: 'High in the air, the vapor cools and condenses into tiny droplets. Billions of droplets make a cloud.',
    interactionType: 'tooltip',
    region: { shape: 'ellipse', wPct: 24, hPct: 22 },
    calloutTone: 'light',
  },
  {
    id: 'q-condense',
    xPct: 50,
    yPct: 50,
    imageIndex: 2,
    interactionType: 'question',
    question: {
      type: 'multiple-choice',
      text: 'What is it called when vapor turns back into droplets?',
      choices: ['Condensation', 'Evaporation', 'Runoff', 'Melting'],
      correctAnswer: 'Condensation',
    },
  },
  {
    id: 'rain',
    xPct: 32,
    yPct: 38,
    imageIndex: 3,
    label: 'Droplets fall as precipitation',
    text: 'When droplets join and grow heavy, they fall as rain, snow, sleet or hail.',
    interactionType: 'tooltip',
    region: { shape: 'rect', wPct: 16, hPct: 12, cornerPct: 12 },
  },
  {
    id: 'q-order',
    xPct: 50,
    yPct: 50,
    imageIndex: 3,
    interactionType: 'question',
    question: {
      type: 'sorting',
      text: 'Put the steps of the water cycle in order.',
      sortingItems: ['Evaporation', 'Condensation', 'Precipitation'],
    },
  },
  {
    id: 'q-ocean',
    xPct: 50,
    yPct: 50,
    imageIndex: 3,
    interactionType: 'question',
    question: {
      type: 'multiple-choice',
      text: 'Where does most evaporation happen?',
      choices: ['Oceans', 'Lakes', 'Rivers', 'Glaciers'],
      correctAnswer: 'Oceans',
    },
  },
];

export const GL_SET: GuidedLearningSet = {
  id: 'pg-gl-water',
  schemaVersion: 3,
  title: 'The water cycle',
  description:
    'Follow one drop of water from the ocean to the clouds and back.',
  imageUrls: GL_SLIDES,
  steps: GL_STEPS,
  mode: 'structured',
  createdAt: SAVED - 20 * DAY,
  updatedAt: SAVED - 2 * DAY,
};

export const GL_SESSION_ID = 'pg-gl-session';

const QUESTION_IDS = ['q-evaporate', 'q-condense', 'q-order', 'q-ocean'];
const KEY: Record<string, string | string[]> = {
  'q-evaporate': 'Heat from the sun',
  'q-condense': 'Condensation',
  'q-order': ['Evaporation', 'Condensation', 'Precipitation'],
  'q-ocean': 'Oceans',
};

// Per student: how many questions they reached, and which they got wrong.
const PROGRESS: { reached: number; wrong?: string[] }[] = [
  { reached: 4 },
  { reached: 4, wrong: ['q-condense'] },
  { reached: 4 },
  { reached: 4, wrong: ['q-order', 'q-ocean'] },
  { reached: 4 },
  { reached: 3 },
  { reached: 2, wrong: ['q-evaporate'] },
  { reached: 4 },
  { reached: 4, wrong: ['q-ocean'] },
  { reached: 1 },
  { reached: 0 },
  { reached: 4 },
  { reached: 0 },
  { reached: 4, wrong: ['q-condense', 'q-order'] },
];

const WRONG: Record<string, string | string[]> = {
  'q-evaporate': 'Wind',
  'q-condense': 'Evaporation',
  'q-order': ['Condensation', 'Evaporation', 'Precipitation'],
  'q-ocean': 'Lakes',
};

const responseFor = (
  s: MockStudent,
  i: number
): GuidedLearningResponse | null => {
  const p = PROGRESS[i] ?? { reached: 0 };
  if (p.reached === 0 && i % 2 === 0) return null;
  const startedAt = NOW - (30 - i) * MIN;
  const ids = QUESTION_IDS.slice(0, p.reached);
  return {
    sessionId: GL_SESSION_ID,
    studentAnonymousId: s.uid,
    answers: ids.map((stepId) => {
      const wrong = p.wrong?.includes(stepId) ?? false;
      return {
        stepId,
        answer: wrong ? WRONG[stepId] : KEY[stepId],
        isCorrect: !wrong,
      };
    }),
    completedAt: p.reached === QUESTION_IDS.length ? startedAt + 9 * MIN : null,
    startedAt,
    score:
      p.reached === QUESTION_IDS.length
        ? Math.round(
            ((QUESTION_IDS.length - (p.wrong?.length ?? 0)) /
              QUESTION_IDS.length) *
              100
          )
        : null,
    classPeriod: PERIOD_1.name,
    classId: PERIOD_1.id,
  };
};

export const GL_RESPONSES = PERIOD_1_STUDENTS.map(responseFor).filter(
  (r): r is GuidedLearningResponse => r !== null
);

/** The session doc the results read, as an assignment to Period 1 writes it. */
export const GL_SESSION_DOC = {
  id: GL_SESSION_ID,
  title: GL_SET.title,
  mode: GL_SET.mode,
  imageUrls: GL_SLIDES,
  publicSteps: GL_STEPS.map(toPublicStep),
  teacherUid: 'mock-user-id',
  createdAt: NOW - 45 * MIN,
  classId: PERIOD_1.id,
  classIds: [PERIOD_1.id],
  periodNames: [PERIOD_1.name],
  scoreVisibility: 'none',
  playerV2: true,
};

// How far each student got and where they clicked off target, for Engagement.
const STEP_MS = [6200, 8100, 4300, 15800, 7400, 11200, 5200, 21400, 9800];
const progressFor = (s: MockStudent, i: number) => {
  const p = PROGRESS[i] ?? { reached: 0 };
  // Questions sit at steps 4, 6, 8 and 9; a student who reached none still opened the first slides.
  const furthest = [2, 3, 5, 7, 8][p.reached] ?? 2;
  const steps = Object.fromEntries(
    GL_STEPS.slice(0, furthest + 1).map((step, n) => [
      step.id,
      {
        ms: STEP_MS[n] + ((i * 731) % 4000),
        misclicks: (i + n) % 4 === 0 ? 2 : 0,
        hinted: (i + n) % 7 === 0,
        ...((i + n) % 4 === 0
          ? {
              clicks: [
                { x: step.xPct + 9, y: step.yPct - 6 },
                { x: step.xPct - 12, y: step.yPct + 8 },
              ],
            }
          : {}),
      },
    ])
  );
  return [
    s.uid,
    {
      furthestStepIdx: furthest,
      completed: p.reached === QUESTION_IDS.length,
      steps,
    },
  ] as const;
};

/** Progress docs by student, as the player writes them. */
export const GL_PROGRESS = Object.fromEntries(
  PERIOD_1_STUDENTS.flatMap((s, i) =>
    responseFor(s, i) ? [progressFor(s, i)] : []
  )
);

const LIBRARY_TITLES = [
  'Layers of the Earth',
  'Parts of a plant cell',
  'Reading a weather map',
  'How a volcano erupts',
  'The rock cycle',
];

const metadata = (
  id: string,
  title: string,
  stepCount: number,
  i: number
): GuidedLearningSetMetadata => ({
  id,
  title,
  stepCount,
  mode: 'structured',
  imageUrl: GL_SLIDES[i % GL_SLIDES.length],
  driveFileId: `drive-${id}`,
  createdAt: SAVED - (i + 1) * DAY,
  updatedAt: SAVED - (i + 1) * DAY,
});

/** The teacher's library: the sample activity first, then five more. */
export const GL_LIBRARY: GuidedLearningSetMetadata[] = [
  metadata(GL_SET.id, GL_SET.title, GL_STEPS.length, 0),
  ...LIBRARY_TITLES.map((title, i) =>
    metadata(`pg-gl-${i}`, title, 6 + i * 2, i + 1)
  ),
];

export const GL_ASSIGNMENT: GuidedLearningAssignment = {
  id: GL_SESSION_ID,
  setId: GL_SET.id,
  setTitle: GL_SET.title,
  sessionId: GL_SESSION_ID,
  teacherUid: 'mock-user-id',
  status: 'active',
  createdAt: NOW - 45 * MIN,
  updatedAt: NOW - 45 * MIN,
  source: 'personal',
  rosterIds: [PERIOD_1.id],
};
