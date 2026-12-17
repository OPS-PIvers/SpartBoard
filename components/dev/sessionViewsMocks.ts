/**
 * sessionViewsMocks — fixture builders for SessionViewsDevHarness.
 *
 * Each builder returns an object typed as the REAL data type from `@/types`
 * (no `any` casts), so the harness exercises the live monitor/results views
 * against representative data without a Firestore round-trip. The fixtures
 * deliberately span the interesting per-student states the views branch on:
 *   - completed responses across the score spectrum (high / mid / low)
 *   - an in-progress attempt
 *   - a joined-only attempt (no answers yet)
 *   - a response carrying tab-switch warnings
 *   - a locked / auto-submitted response
 *
 * Keep these as plain data — no React, no Firestore. They must satisfy every
 * REQUIRED field on the underlying interfaces (`pnpm run type-check` is the
 * gate); optional fields are filled only where a view reads them.
 */

import {
  ClassRoster,
  QuizSession,
  QuizSessionStatus,
  QuizResponse,
  QuizData,
  QuizConfig,
  QuizPublicQuestion,
  VideoActivitySession,
  VideoActivityResponse,
  VideoActivityQuestion,
} from '@/types';
import { getLocalIsoDate } from '@/utils/localDate';

const QUIZ_ID = 'dev-quiz-1';
const QUIZ_SESSION_ID = 'dev-quiz-session-1';
const VA_ID = 'dev-va-1';
const VA_SESSION_ID = 'dev-va-session-1';

// Current time so relative-time formatting in the views reads realistically
// ("5 minutes ago", not "2 years ago"). Date.now() is fine in source files —
// the restriction is specific to workflow scripts.
export const NOW = Date.now();

/* ─── Quiz quiz data ─────────────────────────────────────────────────────── */

const QUIZ_Q1_ID = 'q1';
const QUIZ_Q2_ID = 'q2';

export function makeQuizData(): QuizData {
  return {
    id: QUIZ_ID,
    title: 'Fractions Review',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW - 3_600_000,
    questions: [
      {
        id: QUIZ_Q1_ID,
        type: 'MC',
        text: 'What is 1/2 + 1/4?',
        timeLimit: 30,
        correctAnswer: '3/4',
        incorrectAnswers: ['1/4', '2/6', '1/8'],
        points: 1,
      },
      {
        id: QUIZ_Q2_ID,
        type: 'FIB',
        text: 'Simplify 4/8 to lowest terms.',
        timeLimit: 0,
        correctAnswer: '1/2',
        incorrectAnswers: [],
        points: 1,
      },
    ],
  };
}

function quizPublicQuestions(): QuizPublicQuestion[] {
  return [
    {
      id: QUIZ_Q1_ID,
      type: 'MC',
      text: 'What is 1/2 + 1/4?',
      timeLimit: 30,
      choices: ['3/4', '1/4', '2/6', '1/8'],
    },
    {
      id: QUIZ_Q2_ID,
      type: 'FIB',
      text: 'Simplify 4/8 to lowest terms.',
      timeLimit: 0,
    },
  ];
}

/** A Quiz assignment as teachers run it: self-paced, so the monitor offers Live view. */
export function makeQuizSession(
  status: QuizSessionStatus = 'active'
): QuizSession {
  return {
    ...makeReviewSession(status),
    sessionMode: 'student',
    widgetKind: 'quiz',
  };
}

/** A teacher-paced Review, where the board sets the question. */
export function makeReviewSession(
  status: QuizSessionStatus = 'active'
): QuizSession {
  return {
    id: QUIZ_SESSION_ID,
    assignmentId: QUIZ_SESSION_ID,
    quizId: QUIZ_ID,
    quizTitle: 'Fractions Review',
    teacherUid: 'mock-user-id',
    status,
    sessionMode: 'teacher',
    widgetKind: 'review',
    currentQuestionIndex:
      status === 'waiting' ? -1 : status === 'ended' ? 1 : 0,
    startedAt: status === 'waiting' ? null : NOW - 600_000,
    endedAt: status === 'ended' ? NOW - 60_000 : null,
    code: 'ABC123',
    totalQuestions: 2,
    publicQuestions: quizPublicQuestions(),
    periodNames: ['Period 3'],
    tabWarningsEnabled: true,
    // Keeps the harness's raised-hand fixture reachable under the new gate.
    handRaiseEnabled: true,
  };
}

export function makeQuizConfig(): QuizConfig {
  return {
    view: 'monitor',
    selectedQuizId: QUIZ_ID,
    selectedQuizTitle: 'Fractions Review',
    activeAssignmentId: QUIZ_SESSION_ID,
    activeLiveSessionCode: 'ABC123',
    resultsSessionId: QUIZ_SESSION_ID,
    periodNames: ['Period 3'],
  };
}

/* ─── Quiz responses ─────────────────────────────────────────────────────── */

// Minimal Timestamp stand-in so mocks stay free of the Firestore SDK.
function fakeTimestamp(ms: number): import('firebase/firestore').Timestamp {
  return {
    toMillis: () => ms,
    seconds: Math.floor(ms / 1000),
    nanoseconds: (ms % 1000) * 1_000_000,
  } as import('firebase/firestore').Timestamp;
}

function quizCompleted(
  key: string,
  pin: string,
  q1Answer: string,
  q2Answer: string,
  warnings = 0
): QuizResponse {
  return {
    _responseKey: key,
    studentUid: key,
    pin,
    joinedAt: NOW - 540_000,
    status: 'completed',
    answers: [
      { questionId: QUIZ_Q1_ID, answer: q1Answer, answeredAt: NOW - 480_000 },
      { questionId: QUIZ_Q2_ID, answer: q2Answer, answeredAt: NOW - 420_000 },
    ],
    score: null,
    submittedAt: NOW - 400_000,
    classPeriod: 'Period 3',
    completedAttempts: 1,
    ...(warnings > 0 ? { tabSwitchWarnings: warnings } : {}),
  };
}

/** Saved earlier attempts for the harness attempt picker: student 1001 missed both the first time. */
export function makeQuizAttemptCopies(
  responseKey: string
): (Partial<QuizResponse> & { n: number; closed?: boolean })[] {
  if (responseKey !== 'pin-Period 3-1001') return [];
  return [
    {
      n: 1,
      closed: true,
      studentUid: responseKey,
      submittedAt: NOW - 3_600_000,
      answers: [
        { questionId: QUIZ_Q1_ID, answer: '1/4', answeredAt: NOW - 3_700_000 },
        { questionId: QUIZ_Q2_ID, answer: '4/8', answeredAt: NOW - 3_650_000 },
      ],
    },
  ];
}

export function makeQuizResponses(): QuizResponse[] {
  return [
    // High score — both correct.
    {
      ...quizCompleted('pin-Period 3-1001', '1001', '3/4', '1/2'),
      completedAttempts: 2,
    },
    // Mid score — first correct, second wrong.
    quizCompleted('pin-Period 3-1002', '1002', '3/4', '2/4'),
    // Low score — both wrong, plus a tab-switch warning.
    quizCompleted('pin-Period 3-1003', '1003', '1/4', '4/8', 2),
    // In-progress — one answer submitted, not finished.
    {
      _responseKey: 'pin-Period 3-1004',
      studentUid: 'pin-Period 3-1004',
      pin: '1004',
      joinedAt: NOW - 300_000,
      status: 'in-progress',
      answers: [
        { questionId: QUIZ_Q1_ID, answer: '3/4', answeredAt: NOW - 200_000 },
      ],
      score: null,
      submittedAt: null,
      classPeriod: 'Period 3',
    },
    // Joined only — no answers yet.
    {
      _responseKey: 'pin-Period 3-1005',
      studentUid: 'pin-Period 3-1005',
      pin: '1005',
      joinedAt: NOW - 120_000,
      status: 'joined',
      answers: [],
      score: null,
      submittedAt: null,
      classPeriod: 'Period 3',
    },
    // In-progress with a raised hand (fake Timestamp keeps mocks SDK-free).
    {
      _responseKey: 'pin-Period 3-1007',
      studentUid: 'pin-Period 3-1007',
      pin: '1007',
      joinedAt: NOW - 400_000,
      status: 'in-progress',
      answers: [
        { questionId: QUIZ_Q1_ID, answer: '1/4', answeredAt: NOW - 100_000 },
      ],
      score: null,
      submittedAt: null,
      classPeriod: 'Period 3',
      handRaisedAt: fakeTimestamp(NOW - 90_000),
    },
    // In-progress and stuck — last write well past the 120s threshold.
    {
      _responseKey: 'pin-Period 3-1008',
      studentUid: 'pin-Period 3-1008',
      pin: '1008',
      joinedAt: NOW - 600_000,
      status: 'in-progress',
      answers: [
        { questionId: QUIZ_Q1_ID, answer: '3/4', answeredAt: NOW - 300_000 },
      ],
      score: null,
      submittedAt: null,
      classPeriod: 'Period 3',
      lastWriteAt: fakeTimestamp(NOW - 300_000),
    },
    // Locked / auto-submitted attempt.
    {
      _responseKey: 'pin-Period 3-1006',
      studentUid: 'pin-Period 3-1006',
      pin: '1006',
      joinedAt: NOW - 500_000,
      status: 'completed',
      answers: [
        { questionId: QUIZ_Q1_ID, answer: '1/8', answeredAt: NOW - 470_000 },
      ],
      score: null,
      submittedAt: NOW - 450_000,
      classPeriod: 'Period 3',
      completedAttempts: 1,
      autoSubmitted: true,
      tabSwitchWarnings: 3,
    },
  ];
}

const QUIZ_ESSAY_ID = 'q3';

/** Fractions Review plus a 4-point written answer the teacher grades. */
export function makeWrittenQuizData(): QuizData {
  const base = makeQuizData();
  return {
    ...base,
    questions: [
      ...base.questions,
      {
        id: QUIZ_ESSAY_ID,
        type: 'free-response',
        text: 'Explain how you know 2/4 and 1/2 are equal.',
        timeLimit: 0,
        correctAnswer: '',
        incorrectAnswers: [],
        points: 4,
      },
    ],
  };
}

function writtenCompleted(
  pin: string,
  q1Answer: string,
  q2Answer: string,
  essayPoints: number | null
): QuizResponse {
  const r = quizCompleted(`pin-Period 3-${pin}`, pin, q1Answer, q2Answer);
  return {
    ...r,
    answers: [
      ...r.answers,
      {
        questionId: QUIZ_ESSAY_ID,
        answer: 'Both are half of the whole when you shade them.',
        answeredAt: NOW - 410_000,
      },
    ],
    ...(essayPoints !== null
      ? {
          grading: {
            [QUIZ_ESSAY_ID]: {
              pointsAwarded: essayPoints,
              gradedBy: 'teacher',
              gradedAt: NOW - 60_000,
            },
          },
        }
      : {}),
  };
}

/** Half the class still has the written answer ungraded. */
export function makeWrittenQuizResponses(): QuizResponse[] {
  return [
    writtenCompleted('1001', '3/4', '1/2', 4),
    writtenCompleted('1002', '3/4', '1/2', null),
    writtenCompleted('1003', '3/4', '2/4', null),
    writtenCompleted('1004', '3/4', '2/4', 2),
    writtenCompleted('1005', '1/4', '4/8', null),
    writtenCompleted('1006', '3/4', '1/2', 3),
  ];
}

/* ─── Video Activity data ────────────────────────────────────────────────── */

const VA_Q1_ID = 'vq1';
const VA_Q2_ID = 'vq2';

function vaQuestions(): VideoActivityQuestion[] {
  return [
    {
      id: VA_Q1_ID,
      type: 'MC',
      text: 'What gas do plants absorb during photosynthesis?',
      timeLimit: 0,
      timestamp: 45,
      correctAnswer: 'Carbon dioxide',
      incorrectAnswers: ['Oxygen', 'Nitrogen', 'Hydrogen'],
      points: 1,
    },
    {
      id: VA_Q2_ID,
      type: 'FIB',
      text: 'Photosynthesis happens in the ____ of the cell.',
      timeLimit: 0,
      timestamp: 120,
      correctAnswer: 'chloroplast',
      incorrectAnswers: [],
      points: 1,
    },
  ];
}

export function makeVaSession(
  status: VideoActivitySession['status'] = 'active'
): VideoActivitySession {
  return {
    id: VA_SESSION_ID,
    activityId: VA_ID,
    activityTitle: 'Photosynthesis Explained',
    assignmentName: 'Photosynthesis — Period 1',
    teacherUid: 'mock-user-id',
    youtubeUrl: 'https://www.youtube.com/watch?v=dev-mock',
    questions: vaQuestions(),
    status,
    allowedPins: [],
    createdAt: NOW - 7_200_000,
    endedAt: status === 'ended' ? NOW - 60_000 : undefined,
    periodNames: ['Period 1'],
  };
}

/* ─── Video Activity responses ───────────────────────────────────────────── */

function vaResponse(
  key: string,
  pin: string,
  answers: { questionId: string; answer: string }[],
  completed: boolean,
  warnings = 0
): VideoActivityResponse {
  return {
    _responseKey: key,
    studentUid: key,
    pin,
    joinedAt: NOW - 540_000,
    answers: answers.map((a, i) => ({
      questionId: a.questionId,
      answer: a.answer,
      answeredAt: NOW - 480_000 + i * 30_000,
    })),
    completedAt: completed ? NOW - 400_000 : null,
    score: null,
    classPeriod: 'Period 1',
    ...(completed ? { completedAttempts: 1 } : {}),
    ...(warnings > 0 ? { tabSwitchWarnings: warnings } : {}),
  };
}

export function makeVaResponses(): VideoActivityResponse[] {
  return [
    // Both correct.
    vaResponse(
      'pin-Period 1-2001',
      '2001',
      [
        { questionId: VA_Q1_ID, answer: 'Carbon dioxide' },
        { questionId: VA_Q2_ID, answer: 'chloroplast' },
      ],
      true
    ),
    // One correct, one wrong.
    vaResponse(
      'pin-Period 1-2002',
      '2002',
      [
        { questionId: VA_Q1_ID, answer: 'Carbon dioxide' },
        { questionId: VA_Q2_ID, answer: 'nucleus' },
      ],
      true
    ),
    // Both wrong, with tab warnings.
    vaResponse(
      'pin-Period 1-2003',
      '2003',
      [
        { questionId: VA_Q1_ID, answer: 'Oxygen' },
        { questionId: VA_Q2_ID, answer: 'mitochondria' },
      ],
      true,
      2
    ),
    // In-progress — one answer so far.
    vaResponse(
      'pin-Period 1-2004',
      '2004',
      [{ questionId: VA_Q1_ID, answer: 'Carbon dioxide' }],
      false
    ),
    // Joined only — no answers.
    vaResponse('pin-Period 1-2005', '2005', [], false),
  ];
}

const VA_SA_ID = 'vq3';

/** The activity with a short-answer question; one answer is graded, two wait. */
export function makeVaShortAnswerSession(): VideoActivitySession {
  const base = makeVaSession('ended');
  return {
    ...base,
    questions: [
      ...base.questions,
      {
        id: VA_SA_ID,
        type: 'SA',
        text: 'Explain why leaves look green.',
        timeLimit: 0,
        timestamp: 185,
        correctAnswer: '',
        incorrectAnswers: [],
        points: 2,
      },
    ],
  };
}

export function makeVaShortAnswerResponses(): VideoActivityResponse[] {
  const written = [
    'Chlorophyll reflects green light and absorbs red and blue light.',
    'Because of chlorophyll.',
    'The leaves are green because the plant is healthy and gets lots of water from the roots.',
  ];
  return makeVaResponses().map((r, i) => {
    if (i > 2) return r;
    const answeredAt = NOW - 420_000;
    return {
      ...r,
      answers: [
        ...r.answers,
        { questionId: VA_SA_ID, answer: written[i], answeredAt },
      ],
      ...(i === 0
        ? {
            grading: {
              [VA_SA_ID]: {
                pointsAwarded: 2,
                gradedBy: 'mock-user-id',
                gradedAt: NOW - 60_000,
                answeredAt,
              },
            },
          }
        : {}),
    };
  });
}

/** Two classes on one assignment; `perPeriod` gives each class its own Start and Pause. */
export function makeVaMultiClassSession(
  perPeriod: boolean,
  status: VideoActivitySession['status'] = 'active'
): VideoActivitySession {
  const period = (label: string, state: 'open' | 'paused') => ({
    label,
    state,
    openAt: null,
    closeAt: state === 'open' ? NOW + 25 * 60_000 : null,
    bellPeriodId: null,
    verified: true,
  });
  return {
    ...makeVaSession(status),
    assignmentName: 'Photosynthesis',
    periodNames: ['Period 1', 'Period 3'],
    classIds: ['cl-1', 'cl-3'],
    classPeriodByClassId: { 'cl-1': 'Period 1', 'cl-3': 'Period 3' },
    ...(perPeriod
      ? {
          periodAccess: {
            'cl-1': period('Period 1', 'paused'),
            'cl-3': period('Period 3', 'open'),
          },
        }
      : {}),
  };
}

/** The single-class responses plus a second class, each tagged with its class. */
export function makeVaMultiClassResponses(): VideoActivityResponse[] {
  const p1 = makeVaResponses().map((r) => ({ ...r, classId: 'cl-1' }));
  const p3 = [
    vaResponse(
      'pin-Period 3-3001',
      '3001',
      [
        { questionId: VA_Q1_ID, answer: 'Carbon dioxide' },
        { questionId: VA_Q2_ID, answer: 'chloroplast' },
      ],
      true
    ),
    vaResponse(
      'pin-Period 3-3002',
      '3002',
      [{ questionId: VA_Q1_ID, answer: 'Oxygen' }],
      false
    ),
    vaResponse('pin-Period 3-3003', '3003', [], false),
  ].map((r) => ({ ...r, classPeriod: 'Period 3', classId: 'cl-3' }));
  return [...p1, ...p3];
}

/* ─── Timed (overall time limit) fixtures ─────────────────────────────────── */

const TIMED_STARTS: Record<string, number> = {
  'pin-Period 3-1004': NOW - 17 * 60_000 - 48_000,
  'pin-Period 3-1005': NOW - 4 * 60_000,
  'pin-Period 3-1007': NOW - 29 * 60_000 - 20_000,
  'pin-Period 3-1008': NOW - 22 * 60_000,
};

/** A self-paced session with a 30 minute limit. */
export function makeTimedQuizSession(
  status: QuizSessionStatus = 'active'
): QuizSession {
  return {
    ...makeQuizSession(status),
    sessionMode: 'student',
    timeLimitMinutes: 30,
  };
}

/** Responses with server-stamped attempt starts; 1006 ran out of time. */
export function makeTimedQuizResponses(): QuizResponse[] {
  return makeQuizResponses().map((r) => {
    const key = r._responseKey ?? r.studentUid;
    const start = TIMED_STARTS[key];
    if (start != null) return { ...r, attemptStartedAt: fakeTimestamp(start) };
    if (key === 'pin-Period 3-1006')
      return {
        ...r,
        autoSubmitted: undefined,
        tabSwitchWarnings: 0,
        timeUp: true,
      };
    return r;
  });
}

/** The student's own in-progress response with `remainingMs` left on the clock. */
export function makeTimedStudentResponse(remainingMs: number): QuizResponse {
  return {
    _responseKey: 'pin-Period 3-1004',
    studentUid: 'pin-Period 3-1004',
    pin: '1004',
    joinedAt: NOW - 30 * 60_000 + remainingMs,
    status: 'in-progress',
    answers: [],
    score: null,
    submittedAt: null,
    classPeriod: 'Period 3',
    attemptStartedAt: fakeTimestamp(NOW - 30 * 60_000 + remainingMs),
    lastWriteAt: fakeTimestamp(NOW - 30_000),
  };
}

/* ─── Review game results ────────────────────────────────────────────────── */

export function makeReviewGameSession(): QuizSession {
  return {
    ...makeQuizSession('ended'),
    sessionMode: 'game',
    widgetKind: 'review',
    speedBonusEnabled: true,
    streakBonusEnabled: true,
  };
}

// First tries live in `answers`; `game` holds every try's points (plan D25).
function reviewPlayer(
  pin: string,
  q1: string,
  q2: string,
  points: number,
  answered: number
): QuizResponse {
  const q1Right = q1 === '3/4';
  const q2Right = q2 === '1/2';
  return {
    ...quizCompleted(`pin-Period 3-${pin}`, pin, q1, q2),
    answers: [
      {
        questionId: QUIZ_Q1_ID,
        answer: q1,
        answeredAt: NOW - 480_000,
        isCorrect: q1Right,
      },
      {
        questionId: QUIZ_Q2_ID,
        answer: q2,
        answeredAt: NOW - 470_000,
        isCorrect: q2Right,
      },
    ],
    game: {
      points,
      streak: 0,
      answered,
      correct: Math.round(answered * 0.7),
      firstTry: { [QUIZ_Q1_ID]: q1Right, [QUIZ_Q2_ID]: q2Right },
      lastCorrect: { [QUIZ_Q1_ID]: true, [QUIZ_Q2_ID]: true },
      last: null,
    },
  };
}

export function makeReviewGameResponses(): QuizResponse[] {
  return [
    reviewPlayer('1001', '3/4', '1/2', 18.4, 22),
    reviewPlayer('1002', '3/4', '2/4', 15.25, 19),
    reviewPlayer('1003', '1/4', '1/2', 15.25, 18),
    reviewPlayer('1007', '1/4', '4/8', 9.8, 14),
    reviewPlayer('1008', '3/4', '1/2', 21.05, 24),
  ];
}

/** Two-page PDF of small print, as a data URL, so zoom sharpness is easy to judge. */
function smallPrintPdfDataUrl(): string {
  const page = (n: number) =>
    `BT /F1 8 Tf 72 740 Td 11 TL ${Array.from(
      { length: 50 },
      (_, i) =>
        `(Page ${n}, line ${i + 1}: small print should stay sharp at 400% zoom.) '`
    ).join(' ')} ET`;
  const objs = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 5 0 R/Resources<</Font<</F1 7 0 R>>>>>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 6 0 R/Resources<</Font<</F1 7 0 R>>>>>>',
    `<</Length ${page(1).length}>>stream\n${page(1)}\nendstream`,
    `<</Length ${page(2).length}>>stream\n${page(2)}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj${o}endobj\n`;
  });
  const xref = body.length;
  const rows = offsets
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('');
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${rows}`;
  body += `trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return `data:application/pdf;base64,${btoa(body)}`;
}

/** A 2000px-wide raster with fine print, drawn at runtime. */
function finePrintImageDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 2000;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 2000, 1200);
  ctx.fillStyle = '#1e293b';
  ctx.font = '14px sans-serif';
  for (let y = 30; y < 1200; y += 22) {
    ctx.fillText(
      `Row ${Math.round(y / 22)}: fine print in a 2000px image is readable when zoomed.`,
      30,
      y
    );
  }
  return canvas.toDataURL('image/png');
}

/** Self-paced written question with image, passage and PDF stimuli, quoting on. */
export function makeStimulusQuizSession(): QuizSession {
  const base = makeTimedQuizSession('active');
  const [first, ...rest] = base.publicQuestions;
  return {
    ...base,
    stimuli: [
      {
        id: 'dev-stim-image',
        type: 'image',
        url: finePrintImageDataUrl(),
        label: 'Fine print image',
      },
      {
        id: 'dev-stim-passage',
        type: 'text',
        url: '',
        label: 'Passage',
        text: 'Researchers pooled results from many studies of group therapy for chronic pain. The difference in the means between the group that received group therapy and the group that did not was not large.',
      },
      {
        id: 'dev-stim-pdf',
        type: 'pdf',
        url: smallPrintPdfDataUrl(),
        label: 'Small print PDF',
      },
    ],
    allowStimulusQuotes: true,
    publicQuestions: [
      {
        ...first,
        type: 'free-response',
        timeLimit: 0,
        text: 'Describe the effect size reported in the study. Quote the passage.',
        choices: undefined,
        stimulusIds: ['dev-stim-image', 'dev-stim-passage', 'dev-stim-pdf'],
      },
      ...rest,
    ],
  };
}

/** Passage and PDF with highlights, notes, guide bar and quoting all on. */
export function makePassageToolsQuizSession(): QuizSession {
  const base = makeStimulusQuizSession();
  const passage = [
    'Researchers pooled results from 24 studies of group therapy for chronic pain. Each study compared adults who met weekly in a therapy group with adults who received usual care.',
    'Across the studies, the group therapy participants reported slightly less pain after twelve weeks. The difference in the means between the two groups was small. The authors reported an effect size of 0.21, with a 95% confidence interval from 0.08 to 0.34.',
    'The researchers noted that most studies were short. Only six of them followed participants for longer than six months. Studies with larger samples tended to report smaller effects than studies with fewer than 50 participants.',
    'The authors concluded that group therapy may offer a modest benefit. They recommended longer trials with larger samples before schools or clinics change their programs.',
  ].join('\n\n');
  return {
    ...base,
    stimuli: (base.stimuli ?? []).map((s) =>
      s.type === 'text' ? { ...s, label: 'Study summary', text: passage } : s
    ),
    allowStimulusHighlights: true,
    allowLineReader: true,
    stimulusTabs: true,
    publicQuestions: base.publicQuestions.map((q, i) =>
      i === 0
        ? {
            ...q,
            stimulusIds: ['dev-stim-passage', 'dev-stim-pdf', 'dev-stim-image'],
          }
        : q
    ),
  };
}

function sampleFigureDataUrl(
  width: number,
  height: number,
  title: string,
  fill: string
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = fill;
  const bars = 5;
  const gap = width / (bars * 2 + 1);
  for (let i = 0; i < bars; i += 1) {
    const h = (height - 160) * ((i + 2) / (bars + 2));
    ctx.fillRect(gap * (i * 2 + 1), height - 60 - h, gap, h);
  }
  ctx.fillStyle = '#1e293b';
  ctx.font = `bold ${Math.round(width / 16)}px sans-serif`;
  ctx.fillText(title, 24, 64);
  return canvas.toDataURL('image/png');
}

/** Self-paced MC question with a tall picture (two pictures when `two`), stimulus tabs on. */
export function makePictureStimulusQuizSession(two = false): QuizSession {
  const base = makeTimedQuizSession('active');
  const [first, ...rest] = base.publicQuestions;
  return {
    ...base,
    stimulusTabs: true,
    stimuli: [
      {
        id: 'dev-stim-tall',
        type: 'image',
        url: sampleFigureDataUrl(600, 1100, 'Plant height', '#15803d'),
        label: 'Tall figure',
      },
      {
        id: 'dev-stim-wide',
        type: 'image',
        url: sampleFigureDataUrl(1400, 700, 'Rainfall by month', '#2563eb'),
        label: 'Wide chart',
      },
    ],
    publicQuestions: [
      {
        ...first,
        timeLimit: 0,
        type: 'MC',
        text: 'Which week shows the largest growth in plant height?',
        choices: ['Week 1', 'Week 2', 'Week 4', 'Week 5'],
        stimulusIds: two
          ? ['dev-stim-tall', 'dev-stim-wide']
          : ['dev-stim-tall'],
      },
      ...rest,
    ],
  };
}

/** A self-paced session whose first question is a whiteboard response. */
export function makeWhiteboardQuizSession(): QuizSession {
  const base = makeTimedQuizSession('active');
  const [first, ...rest] = base.publicQuestions;
  return {
    ...base,
    mediaResponseEnabled: true,
    whiteboardResponseEnabled: true,
    publicQuestions: [
      {
        ...first,
        type: 'free-response',
        timeLimit: 0,
        text: 'What keeps the planets moving in orbits around the Sun instead of flying off into space or falling into the Sun? Draw it and explain.',
        choices: undefined,
        recording: {
          mode: 'whiteboard',
          prepSeconds: 0,
          limitSeconds: 180,
          prepExpiry: 'armed',
          takeLimit: 2,
          explainAloud: true,
          review: true,
          startingPage: { pattern: { kind: 'grid' } },
        },
      },
      ...rest,
    ],
  };
}

/** One spoken question with a take that is still saving or that failed to save. */
export function makeSpokenQuizFixture(state: 'pending' | 'failed'): {
  session: QuizSession;
  response: QuizResponse;
} {
  const base = makeTimedQuizSession('active');
  const [first] = base.publicQuestions;
  const session: QuizSession = {
    ...base,
    mediaResponseEnabled: true,
    totalQuestions: 1,
    publicQuestions: [
      {
        ...first,
        type: 'free-response',
        timeLimit: 0,
        text: 'Describe your weekend plans in Spanish.',
        choices: undefined,
        recording: {
          mode: 'audio',
          prepSeconds: 0,
          limitSeconds: 90,
          prepExpiry: 'armed',
          takeLimit: null,
        },
      },
    ],
  };
  const response: QuizResponse = {
    ...makeTimedStudentResponse(12 * 60_000),
    recordingNoticeAckedAt: NOW - 20 * 60_000,
    answers: [
      {
        questionId: first.id,
        answer: '',
        answeredAt: NOW - 60_000,
        status: 'submitted',
        takeIndex: 1,
        artifacts: [
          {
            id: 'dev-take-1',
            slot: 'primary',
            kind: 'audio',
            storagePath: 'dev/take.webm',
            uploadState: state,
            durationMs: 42_000,
            mimeType: 'audio/webm',
          },
        ],
      },
    ],
  };
  return { session, response };
}

/** Self-paced math question with a Desmos graphing calculator beside it. */
export function makeCalculatorQuizSession(canSwitch = false): QuizSession {
  const base = makeTimedQuizSession('active');
  const [first, ...rest] = base.publicQuestions;
  return {
    ...base,
    stimulusTabs: true,
    stimuli: [
      {
        id: 'dev-stim-calc',
        type: 'calculator',
        url: '',
        label: '',
        calculator: 'graphing',
        ...(canSwitch ? { calculatorSwitch: true } : {}),
      },
    ],
    publicQuestions: [
      {
        ...first,
        timeLimit: 0,
        type: 'MC',
        text: 'Where does y = 2x + 3 cross the x-axis?',
        choices: ['x = -1.5', 'x = 1.5', 'x = 3', 'x = -3'],
        stimulusIds: ['dev-stim-calc'],
      },
      ...rest,
    ],
  };
}

/** Self-paced quiz with a Stop after Part 1, split across two class periods. */
export function makeStopQuizSession(
  status: QuizSessionStatus = 'active'
): QuizSession {
  return {
    ...makeQuizSession(status),
    sessionMode: 'student',
    periodNames: ['Period 3', 'Period 5'],
    sections: [
      {
        id: 'sec-1',
        title: 'Part 1',
        questionIds: [QUIZ_Q1_ID],
        stopAfter: true,
      },
      { id: 'sec-2', title: 'Part 2', questionIds: [QUIZ_Q2_ID] },
    ],
  };
}

export function makeStopQuizResponses(): QuizResponse[] {
  const held = (pin: string, period: string): QuizResponse => ({
    _responseKey: `pin-${period}-${pin}`,
    studentUid: `pin-${period}-${pin}`,
    pin,
    joinedAt: NOW - 900_000,
    status: 'in-progress',
    answers: [
      { questionId: QUIZ_Q1_ID, answer: '3/4', answeredAt: NOW - 600_000 },
    ],
    score: null,
    submittedAt: null,
    classPeriod: period,
    partsDone: 1,
    partHeld: true,
  });
  return [
    held('1001', 'Period 3'),
    held('1002', 'Period 3'),
    held('1003', 'Period 3'),
    held('2001', 'Period 5'),
    held('2002', 'Period 5'),
    ...makeQuizResponses().filter((r) => r.status !== 'completed'),
  ];
}

/** Portrait poster with a heading and small handwritten-style notes, like a teacher's anchor chart photo. */
function posterImageDataUrl(title: string, hue: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 600, 800);
  ctx.fillStyle = `hsl(${hue} 60% 40%)`;
  ctx.font = 'bold 44px sans-serif';
  ctx.fillText(title, 40, 80);
  ctx.fillStyle = '#1e293b';
  ctx.font = '26px cursive';
  const notes = [
    '1. Look at the board',
    '2. Gather materials',
    '3. Start quietly',
    '4. Check your work',
    '5. Ask a partner',
  ];
  notes.forEach((n, i) => ctx.fillText(n, 50, 170 + i * 70));
  ctx.strokeStyle = `hsl(${hue} 60% 40%)`;
  ctx.lineWidth = 6;
  ctx.strokeRect(380, 160, 170, 170);
  ctx.fillStyle = '#7c3aed';
  ctx.fillRect(0, 700, 600, 16);
  ctx.fillStyle = '#475569';
  ctx.font = '20px sans-serif';
  ctx.fillText('Orono Classroom Routines', 40, 760);
  return canvas.toDataURL('image/png');
}

const POSTER_ITEMS = [
  'Set Stamina',
  'Get Set',
  'Watch and Wait',
  'Signal the Mode',
  'Check for Task Understanding',
  'Get Noticed',
  'Lead and Empower',
  'Linger and Look Back',
];

/** Self-paced Ordering, Matching and multiple choice questions whose answers carry pictures. */
export function makeOptionImagesQuizSession(
  first: 'Ordering' | 'Matching' | 'MC'
): QuizSession {
  const base = makeTimedQuizSession('active');
  const images = POSTER_ITEMS.map((t, i) => posterImageDataUrl(t, i * 60));
  const ordering = {
    id: 'img-ordering',
    type: 'Ordering' as const,
    text: 'Put the routine steps in order.',
    timeLimit: 0,
    orderingItems: POSTER_ITEMS,
    orderingImages: images,
  };
  const matching = {
    id: 'img-matching',
    type: 'Matching' as const,
    text: 'Match each poster to its routine.',
    timeLimit: 0,
    matchingLeft: POSTER_ITEMS.slice(0, 5),
    matchingLeftImages: images.slice(0, 5),
    matchingRight: [
      'Before work time',
      'During work time',
      'After work time',
      'At lunch',
      'At recess',
      'In the hallway',
    ],
    matchingRightImages: [images[5], images[6], images[7], '', '', ''],
  };
  const mc = {
    id: 'img-mc',
    type: 'MC' as const,
    text: 'Which poster shows how to start quietly?',
    timeLimit: 0,
    choices: POSTER_ITEMS.slice(0, 4),
    choiceImages: images.slice(0, 4),
  };
  const order =
    first === 'Ordering'
      ? [ordering, matching, mc]
      : first === 'Matching'
        ? [matching, ordering, mc]
        : [mc, ordering, matching];
  return {
    ...base,
    totalQuestions: 3,
    publicQuestions: order,
  };
}

/** Shape pictures for picture-only answers. */
function shapeImageDataUrl(shape: string, hue: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 400, 300);
  ctx.fillStyle = `hsl(${hue} 70% 50%)`;
  ctx.beginPath();
  if (shape === 'triangle') {
    ctx.moveTo(200, 40);
    ctx.lineTo(330, 260);
    ctx.lineTo(70, 260);
  } else if (shape === 'square') {
    ctx.rect(90, 40, 220, 220);
  } else if (shape === 'circle') {
    ctx.arc(200, 150, 115, 0, Math.PI * 2);
  } else {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      ctx.lineTo(200 + 120 * Math.cos(a), 150 + 120 * Math.sin(a));
    }
  }
  ctx.closePath();
  ctx.fill();
  return canvas.toDataURL('image/png');
}

const SHAPES = ['triangle', 'square', 'circle', 'hexagon'] as const;
const SHAPE_LABELS = [
  'Picture ACD',
  'Picture CDE',
  'Picture EFG',
  'Picture GHJ',
];
const SHAPE_SIDES = ['Picture KMN', 'Picture MNP', 'Picture PQR'];

/** Multiple choice, Matching and Ordering questions whose answers are only pictures. */
export function makePictureOnlyQuizSession(
  first: 'Ordering' | 'Matching' | 'MC'
): QuizSession {
  const base = makeTimedQuizSession('active');
  const pics = SHAPES.map((s, i) => shapeImageDataUrl(s, i * 70));
  const imageOnlyAnswers = [
    { text: SHAPE_LABELS[0], alt: 'A red triangle' },
    ...SHAPE_LABELS.slice(1).map((text) => ({ text })),
    ...SHAPE_SIDES.map((text) => ({ text })),
  ];
  const mc = {
    id: 'pic-mc',
    type: 'MC' as const,
    text: 'Which shape has three sides?',
    timeLimit: 0,
    choices: [
      SHAPE_LABELS[1],
      SHAPE_LABELS[0],
      SHAPE_LABELS[3],
      SHAPE_LABELS[2],
    ],
    choiceImages: [pics[1], pics[0], pics[3], pics[2]],
    imageOnlyAnswers,
  };
  const ordering = {
    id: 'pic-ordering',
    type: 'Ordering' as const,
    text: 'Order the shapes from fewest sides to most.',
    timeLimit: 0,
    orderingItems: [SHAPE_LABELS[3], SHAPE_LABELS[0], SHAPE_LABELS[1]],
    orderingImages: [pics[3], pics[0], pics[1]],
    imageOnlyAnswers,
  };
  const matching = {
    id: 'pic-matching',
    type: 'Matching' as const,
    text: 'Match each shape to its number of sides.',
    timeLimit: 0,
    matchingLeft: SHAPE_LABELS.slice(0, 3),
    matchingLeftImages: pics.slice(0, 3),
    matchingRight: ['4 sides', '0 sides', '3 sides', '6 sides'],
    matchingRightImages: ['', '', '', ''],
    imageOnlyAnswers,
  };
  const order =
    first === 'Ordering'
      ? [ordering, matching, mc]
      : first === 'Matching'
        ? [matching, ordering, mc]
        : [mc, ordering, matching];
  return { ...base, totalQuestions: 3, publicQuestions: order };
}

/** A quiz with picture-only answers, for the results views. */
export function makePictureOnlyQuizData(): QuizData {
  // Teacher views accept only https pictures; a screenshot script serves these.
  const https = SHAPES.map((s) => `https://example.invalid/${s}.png`);
  return {
    id: QUIZ_ID,
    title: 'Shapes',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW - 3_600_000,
    questions: [
      {
        id: 'pic-mc',
        type: 'MC',
        text: 'Which shape has three sides?',
        timeLimit: 0,
        correctAnswer: SHAPE_LABELS[0],
        incorrectAnswers: SHAPE_LABELS.slice(1),
        answerImages: SHAPE_LABELS.map((text, i) => ({ text, url: https[i] })),
        imageOnlyAnswers: [
          { text: SHAPE_LABELS[0], alt: 'A red triangle' },
          ...SHAPE_LABELS.slice(1).map((text) => ({ text })),
        ],
      },
      {
        id: 'pic-ordering',
        type: 'Ordering',
        text: 'Order the shapes from fewest sides to most.',
        timeLimit: 0,
        correctAnswer: [SHAPE_LABELS[0], SHAPE_LABELS[1], SHAPE_LABELS[3]].join(
          '|'
        ),
        incorrectAnswers: [],
        orderingImages: [https[0], https[1], https[3]],
        imageOnlyAnswers: [
          SHAPE_LABELS[0],
          SHAPE_LABELS[1],
          SHAPE_LABELS[3],
        ].map((text) => ({ text })),
        allowPartialCredit: true,
        points: 3,
      },
    ],
  };
}

export function makePictureOnlyResponses(): QuizResponse[] {
  const [tri, sq, , hex] = SHAPE_LABELS;
  const people: [string, string, string][] = [
    ['Ada', tri, `${tri}|${sq}|${hex}`],
    ['Ben', sq, `${sq}|${tri}|${hex}`],
    ['Cal', tri, `${tri}|${sq}|${hex}`],
    ['Dee', hex, `${hex}|${sq}|${tri}`],
  ];
  return people.map(([, mc, order], i) => {
    const key = `pin-Period 3-30${i + 1}`;
    return {
      _responseKey: key,
      studentUid: key,
      pin: `30${i + 1}`,
      joinedAt: NOW - 600_000,
      status: 'completed',
      answers: [
        { questionId: 'pic-mc', answer: mc, answeredAt: NOW - 500_000 },
        {
          questionId: 'pic-ordering',
          answer: order,
          answeredAt: NOW - 400_000,
        },
      ],
      score: null,
      submittedAt: NOW - 300_000,
      classPeriod: 'Period 3',
      completedAttempts: 1,
    };
  });
}

/* ─── Ordering results ───────────────────────────────────────────────────── */

const ORDERING_KEY = [
  'Signal the Mode',
  'Get Set',
  'Get Noticed',
  'Anchor with a Whisper',
  'Create a To-Do List',
  'Monitor and Adjust',
  'Lead and Empower',
  'Linger and Look Back',
];

/** One Ordering question with a spread of wrong orders, for the results drill-down. */
export function makeOrderingQuizData(): QuizData {
  return {
    id: QUIZ_ID,
    title: 'Catalyst steps',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW - 3_600_000,
    questions: [
      {
        id: 'q-order',
        type: 'Ordering',
        text: 'Put the Catalyst steps into the correct order.',
        timeLimit: 0,
        correctAnswer: ORDERING_KEY.join('|'),
        incorrectAnswers: [],
        points: 8,
        allowPartialCredit: true,
      },
    ],
  };
}

export function makeOrderingResponses(): QuizResponse[] {
  const k = ORDERING_KEY;
  const orders = [
    k,
    k,
    [k[0], k[1], k[2], k[3], k[4], k[5], k[7], k[6]],
    [k[6], k[3], k[5], k[1], k[2], k[7], k[4], k[0]],
    [k[1], k[2], k[3], k[4], k[5], k[6], k[7], k[0]],
    [k[0], k[2], k[1], k[3], k[4], k[5], k[7], k[6]],
    [k[1], k[2], k[0], k[3], k[4], k[5], k[6], k[7]],
  ];
  return orders.map((order, i) => {
    const key = `pin-Period 3-20${i + 1}`;
    return {
      _responseKey: key,
      studentUid: key,
      pin: `20${i + 1}`,
      joinedAt: NOW - 540_000,
      status: 'completed',
      answers: [
        {
          questionId: 'q-order',
          answer: order.join('|'),
          answeredAt: NOW - 420_000,
        },
      ],
      score: null,
      submittedAt: NOW - 400_000,
      classPeriod: 'Period 3',
      completedAttempts: 1,
    };
  });
}

/* ─── Translated fill-in-the-blank results ───────────────────────────────── */

/** Two FIB questions with a Spanish key, as the assign step snapshots it. */
export function makeTranslatedFibQuizData(): QuizData {
  return {
    id: QUIZ_ID,
    title: 'Gr. 7 Circumference',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW - 3_600_000,
    questions: [
      {
        id: 'q-fib-1',
        type: 'FIB',
        text: 'The distance around a circle is called the _________.',
        timeLimit: 0,
        correctAnswer: 'circumference',
        incorrectAnswers: [],
        points: 1,
      },
      {
        id: 'q-fib-2',
        type: 'FIB',
        text: 'A circle has a diameter of 10 meters. Its circumference is about _________.',
        timeLimit: 0,
        correctAnswer: '31.4 meters',
        incorrectAnswers: [],
        points: 1,
      },
    ],
  };
}

export const TRANSLATED_FIB_ANSWERS = {
  'q-fib-1': { es: ['circunferencia'] },
  'q-fib-2': { es: ['31.4 metros'] },
};

/** Spanish-served students at 201-203; 204 took it in English. */
export function makeTranslatedFibResponses(): QuizResponse[] {
  const rows: [string, string][] = [
    ['la circunferencia', '31.4 metros'],
    ['circunferensia', '31.4 m'],
    ['el radio', '31,4 metros'],
    ['circumferance', '31.4 meters'],
  ];
  return rows.map(([a1, a2], i) => {
    const key = `pin-Period 3-20${i + 1}`;
    return {
      _responseKey: key,
      studentUid: key,
      pin: `20${i + 1}`,
      joinedAt: NOW - 540_000,
      status: 'completed',
      answers: [
        { questionId: 'q-fib-1', answer: a1, answeredAt: NOW - 420_000 },
        { questionId: 'q-fib-2', answer: a2, answeredAt: NOW - 410_000 },
      ],
      score: null,
      submittedAt: NOW - 400_000,
      classPeriod: 'Period 3',
      completedAttempts: 1,
    };
  });
}

/** Quiz Results where two students took a Modified version: Level 2 and Level 1. */
export function makeLevelsQuizData(): QuizData {
  const base = makeQuizData();
  return {
    ...base,
    questions: base.questions.map((q) =>
      q.id === QUIZ_Q1_ID
        ? {
            ...q,
            modifiedText: 'Add 1/2 and 1/4. What do you get?',
            modifiedLevel2: { text: 'Half plus a quarter is how much?' },
          }
        : q
    ),
  };
}

export function makeLevelsResponses(): QuizResponse[] {
  const levels: Record<string, 0 | 1 | 2> = {
    'pin-Period 3-1001': 2,
    'pin-Period 3-1002': 1,
  };
  return makeQuizResponses().map((r) =>
    r.studentUid in levels
      ? { ...r, modificationLevel: levels[r.studentUid] }
      : r
  );
}

export const LEVELS_OVERRIDES = {
  'pin-Period 3-1001': {
    modifiedQuestions: true,
    modificationLevel: 2 as const,
  },
  'pin-Period 3-1002': { modifiedQuestions: true },
};

export const TRANSLATED_FIB_OVERRIDES = {
  'pin-Period 3-201': { language: 'es' },
  'pin-Period 3-202': { language: 'es' },
  'pin-Period 3-203': { language: 'es' },
};

/* ─── Quiz results: Free Response answers across two classes ─────────────── */

const QUIZ_FR_ID = 'q-fr';

export function makeQuizFrqData(): QuizData {
  const base = makeQuizData();
  return {
    ...base,
    questions: [
      ...base.questions,
      {
        id: QUIZ_FR_ID,
        type: 'free-response',
        text: 'Explain how you found a common denominator.',
        timeLimit: 0,
        correctAnswer: '',
        incorrectAnswers: [],
        points: 4,
      },
    ],
  };
}

export function makeQuizFrqClassResponses(): QuizResponse[] {
  const answers = [
    'I doubled the 2 so both fractions were fourths.',
    'I listed multiples of 2 and 4 and found 4 first.',
    'Four is a multiple of two so I used four.',
    'I multiplied the denominators together.',
    'I changed 1/2 into 2/4 then added.',
    'I drew a picture with four equal parts.',
  ];
  return answers.map((text, i) => {
    const period = i % 2 === 0 ? 'Period 1' : 'Period 3';
    const pin = String(2001 + i);
    const key = `pin-${period}-${pin}`;
    return {
      _responseKey: key,
      studentUid: key,
      pin,
      joinedAt: NOW - 540_000,
      status: 'completed',
      answers: [
        { questionId: QUIZ_Q1_ID, answer: '3/4', answeredAt: NOW - 480_000 },
        { questionId: QUIZ_Q2_ID, answer: '1/2', answeredAt: NOW - 450_000 },
        {
          questionId: QUIZ_FR_ID,
          answer: `<p>${text}</p>`,
          answeredAt: NOW - 420_000,
        },
      ],
      score: null,
      submittedAt: NOW - 400_000,
      classPeriod: period,
      completedAttempts: 1,
    };
  });
}

/** 2001 left attempt 2 blank, 2003 answered both attempts, 2004 skipped the written answer. */
export function makeFrqAttemptsResponses(): QuizResponse[] {
  return makeQuizFrqClassResponses()
    .slice(0, 4)
    .map((r) => {
      if (r.pin === '2001') {
        return {
          ...r,
          completedAttempts: 1,
          autoSubmitted: true,
          answers: [QUIZ_Q1_ID, QUIZ_Q2_ID, QUIZ_FR_ID].map((questionId) => ({
            questionId,
            answer: '',
            answeredAt: NOW - 60_000,
            unresponded: 'abandoned' as const,
          })),
        };
      }
      if (r.pin === '2004') {
        return {
          ...r,
          answers: r.answers.filter((a) => a.questionId !== QUIZ_FR_ID),
        };
      }
      if (r.pin === '2003') {
        return {
          ...r,
          completedAttempts: 2,
          answers: r.answers.map((a) =>
            a.questionId === QUIZ_FR_ID
              ? {
                  ...a,
                  answer:
                    '<p>Four is a multiple of two. I renamed 1/2 as 2/4 and added the fourths.</p>',
                }
              : a
          ),
        };
      }
      return r;
    });
}

/** Saved first attempts for `makeFrqAttemptsResponses`. */
export function makeFrqAttemptCopies(
  responseKey: string
): (Partial<QuizResponse> & { n: number; closed?: boolean })[] {
  const first: Record<string, string> = {
    'pin-Period 1-2001': 'I doubled the 2 so both fractions were fourths.',
    'pin-Period 1-2003': 'Four is bigger so I used it.',
  };
  const text = first[responseKey];
  if (!text) return [];
  return [
    {
      n: 1,
      closed: true,
      studentUid: responseKey,
      submittedAt: NOW - 86_400_000,
      answers: [
        { questionId: QUIZ_Q1_ID, answer: '3/4', answeredAt: NOW - 86_500_000 },
        { questionId: QUIZ_Q2_ID, answer: '1/2', answeredAt: NOW - 86_450_000 },
        {
          questionId: QUIZ_FR_ID,
          answer: `<p>${text}</p>`,
          answeredAt: NOW - 86_420_000,
        },
      ],
    },
  ];
}

/** A quiz whose last section asks for any 2 of 3 written answers. */
export function makeChooseNQuizData(): QuizData {
  const written = (id: string, text: string) => ({
    id,
    type: 'free-response' as const,
    text,
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
    points: 4,
  });
  return {
    ...makeQuizData(),
    title: 'Unit 4 Test',
    questions: [
      ...makeQuizData().questions,
      written('w1', 'Explain why the treaty failed.'),
      written('w2', 'Compare the two leaders in a short paragraph.'),
      written('w3', 'Describe one cause of the war.'),
    ],
    order: [
      { kind: 'question', id: QUIZ_Q1_ID },
      { kind: 'question', id: QUIZ_Q2_ID },
      { kind: 'section', id: 'sec-written' },
      { kind: 'question', id: 'w1' },
      { kind: 'question', id: 'w2' },
      { kind: 'question', id: 'w3' },
    ],
    sections: [{ id: 'sec-written', title: 'Short answer', chooseCount: 2 }],
  };
}

export function makeChooseNSession(): QuizSession {
  return {
    ...makeQuizSession('ended'),
    quizTitle: 'Unit 4 Test',
    sections: [
      {
        id: 'sec-written',
        title: 'Short answer',
        chooseCount: 2,
        questionIds: ['w1', 'w2', 'w3'],
      },
    ],
  };
}

/** One student answered all three, one passed a throwaway answer, one answered two. */
export function makeChooseNResponses(): QuizResponse[] {
  const done = (
    key: string,
    pin: string,
    written: Record<string, string>,
    passed: string[] = []
  ): QuizResponse => ({
    ...quizCompleted(key, pin, '3/4', '1/2'),
    completedAttempts: 1,
    answers: [
      ...quizCompleted(key, pin, '3/4', '1/2').answers,
      ...Object.entries(written).map(([questionId, answer], i) => ({
        questionId,
        answer,
        answeredAt: NOW - 60_000 + i,
        ...(passed.includes(questionId)
          ? { unresponded: 'passed' as const }
          : {}),
      })),
    ],
  });
  return [
    done('pin-Period 3-1001', '1001', {
      w1: 'The treaty punished one side so hard that it wanted revenge.',
      w2: 'One leader built alliances while the other acted alone.',
      w3: 'Rising nationalism pushed countries to compete for land.',
    }),
    done(
      'pin-Period 3-1002',
      '1002',
      {
        w1: 'N/A',
        w2: 'Both leaders wanted power but used different methods.',
        w3: 'An assassination set off a chain of alliances.',
      },
      ['w1']
    ),
    done('pin-Period 3-1003', '1003', {
      w1: 'It was too harsh.',
      w2: 'They were different.',
    }),
  ];
}

/** Period 3 roster for the quiz monitor: the fixture responses' PINs plus students who haven't joined. */
export function makeQuizMonitorRoster(): ClassRoster {
  const names = [
    ['Ada', 'Lovelace'],
    ['Grace', 'Hopper'],
    ['Katherine', 'Johnson'],
    ['Alan', 'Turing'],
    ['Edsger', 'Dijkstra'],
    ['Barbara', 'Liskov'],
    ['Donald', 'Knuth'],
    ['Margaret', 'Hamilton'],
    ['Radia', 'Perlman'],
    ['Maximiliano', 'Fernandez-Castellanos-Whitfield'],
    ['J', 'Ng'],
    ['Hedy', 'Lamarr'],
    ['Frances', 'Allen'],
    ['Tim', 'Berners-Lee'],
  ];
  return {
    id: 'roster-p3',
    name: 'Period 3',
    driveFileId: null,
    studentCount: names.length,
    createdAt: NOW,
    absent: { date: getLocalIsoDate(), studentIds: ['s-11', 's-12'] },
    students: names.map(([firstName, lastName], i) => ({
      id: `s-${i + 1}`,
      firstName,
      lastName,
      pin: String(1001 + i),
    })),
  };
}

/** Five questions where one student was dealt three of them from a bank, in draw order. */
export function makeBankDrawQuizData(): QuizData {
  const base = makeQuizData();
  const texts = [
    'What is 1/2 + 1/4?',
    'What is 3/4 - 1/2?',
    'What is 2/3 of 9?',
    'What is 1/5 + 2/5?',
    'What is 5/6 - 1/3?',
  ];
  const answers = ['3/4', '1/4', '6', '3/5', '1/2'];
  return {
    ...base,
    questions: texts.map((text, i) => ({
      ...base.questions[0],
      id: `bank-q${i + 1}`,
      text,
      correctAnswer: answers[i],
      incorrectAnswers: ['1/8', '2/3', '7/8'],
    })),
  };
}

export function makeBankDrawResponses(): QuizResponse[] {
  return [
    {
      _responseKey: 'pin-Period 3-1001',
      studentUid: 'pin-Period 3-1001',
      pin: '1001',
      joinedAt: NOW - 540_000,
      status: 'completed',
      servedQuestionIds: ['bank-q1', 'bank-q4', 'bank-q3'],
      answers: [
        { questionId: 'bank-q1', answer: '3/4', answeredAt: NOW - 480_000 },
        { questionId: 'bank-q4', answer: '3/5', answeredAt: NOW - 450_000 },
        { questionId: 'bank-q3', answer: '7/8', answeredAt: NOW - 420_000 },
      ],
      score: null,
      submittedAt: NOW - 400_000,
      classPeriod: 'Period 3',
      completedAttempts: 1,
    },
  ];
}

/** A vocab quiz: a word bank passage beside typed or drag blanks. */
export function makeVocabQuizSession(blankType?: 'drag'): QuizSession {
  const base = makeTimedQuizSession('active');
  const [first, ...rest] = base.publicQuestions;
  const words = ['protagonist', 'setting', 'conflict', 'resolution', 'theme'];
  return {
    ...base,
    stimuli: [
      {
        id: 'dev-stim-wordbank',
        type: 'word-bank',
        url: '',
        label: 'Word bank',
        wordBankColumns: 2,
        text: 'Actor-Observer Bias\nBelief Perseverance\nCognitive Dissonance\nDiscrimination\nDispositional Attribution\nDownward Social Comparison\n\nEthnocentrism\nExternal Locus of Control\nFundamental Attribution Error\nImplicit Attitudes\nIn-Group Bias\nInternal Locus of Control\n\nJust-World Phenomenon\nMere Exposure Effect\nOptimistic Explanatory Style\nOut-Group Homogeneity\nPessimistic Explanatory Style\nPrejudice\n\nRelative Deprivation\nSelf-Fulfilling Prophecy\nSelf-Serving Bias\nSituational Attribution\nStereotype\nUpward Social Comparison',
      },
    ],
    publicQuestions: [
      {
        ...first,
        type: 'FIB',
        timeLimit: 0,
        text: blankType
          ? 'The ____ is the time and place where a story happens.'
          : "Blaming a classmate's bad grade on laziness, while ignoring that they work nights, is an example of the ____.",
        choices: undefined,
        stimulusIds: blankType ? undefined : ['dev-stim-wordbank'],
        ...(blankType ? { blankType, wordBank: words } : {}),
      },
      ...rest,
    ],
  };
}

/* ─── Teacher audio upload (results) ─────────────────────────────────────── */

const RECORDING_BLOCK = {
  prepSeconds: 0,
  limitSeconds: 120,
  prepExpiry: 'armed' as const,
  takeLimit: null,
};

/** One spoken question and one typed one, for the Upload audio results view. */
export function makeRecordingUploadQuizData(): QuizData {
  return {
    id: QUIZ_ID,
    title: 'Spanish Speaking Check',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW - 3_600_000,
    questions: [
      {
        id: 'rec-q1',
        type: 'free-response',
        text: 'Describe your weekend plans in Spanish.',
        timeLimit: 0,
        correctAnswer: '',
        incorrectAnswers: [],
        points: 4,
        recording: RECORDING_BLOCK,
      },
      {
        id: 'rec-q2',
        type: 'MC',
        text: 'Which word means "tomorrow"?',
        timeLimit: 0,
        correctAnswer: 'mañana',
        incorrectAnswers: ['ayer', 'hoy', 'tarde'],
      },
    ],
  };
}

export function makeRecordingUploadSession(): QuizSession {
  return {
    ...makeQuizSession('ended'),
    quizTitle: 'Spanish Speaking Check',
    mediaResponseEnabled: true,
    totalQuestions: 2,
  };
}

/** A recorded student, one with nothing recorded, and one whose mic never worked. */
export function makeRecordingUploadResponses(uploaded = false): QuizResponse[] {
  const base = (i: number) => {
    const key = `pin-Period 3-40${i + 1}`;
    return {
      _responseKey: key,
      studentUid: key,
      pin: `40${i + 1}`,
      joinedAt: NOW - 600_000,
      status: 'completed' as const,
      score: null,
      submittedAt: NOW - 300_000,
      classPeriod: 'Period 3',
      completedAttempts: 1,
    };
  };
  const mc = {
    questionId: 'rec-q2',
    answer: 'mañana',
    answeredAt: NOW - 400_000,
  };
  const take = (id: string, extra: object = {}) => ({
    questionId: 'rec-q1',
    answer: '',
    answeredAt: NOW - 450_000,
    takeIndex: 0,
    artifacts: [
      {
        id,
        slot: 'primary' as const,
        kind: 'audio' as const,
        mimeType: 'audio/webm',
        durationMs: 42_000,
        uploadState: 'uploaded' as const,
        ...extra,
      },
    ],
  });
  const archived = (id: string) => ({
    [id]: { archiveStatus: 'archived' as const, driveFileId: `drive-${id}` },
  });
  return [
    {
      ...base(0),
      answers: [take('art-ana'), mc],
      artifactArchive: archived('art-ana'),
    },
    uploaded
      ? {
          ...base(1),
          answers: [
            take('art-teacher', {
              mimeType: 'audio/mpeg',
              teacherUpload: true,
            }),
            mc,
          ],
          artifactArchive: archived('art-teacher'),
        }
      : {
          ...base(1),
          answers: [mc],
        },
    {
      ...base(2),
      answers: [
        {
          questionId: 'rec-q1',
          answer: '',
          answeredAt: NOW - 450_000,
          unresponded: 'capture-unavailable' as const,
        },
        mc,
      ],
    },
  ];
}
