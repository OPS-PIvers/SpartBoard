// Mini Apps sample data under a Playground working widget: assignments, sessions, submissions and attempts.

import type {
  ClassRoster,
  MiniAppAssignment,
  MiniAppBestAttempt,
  MiniAppManifest,
  MiniAppSession,
  PeriodAccess,
} from '@/types';
import { HARNESS_UID, userPath } from './widgetGrader/fixtures/types';
import type { LiveData } from './playgroundLiveData';
import {
  PERIOD_1,
  PERIOD_1_STUDENTS,
  PERIOD_3,
  PERIOD_3_STUDENTS,
  type MockStudent,
} from './playgroundClassMocks';
import {
  FRACTION_PIZZA_HTML,
  FRACTION_PIZZA_KEY,
  FRACTION_PIZZA_MANIFEST,
} from './miniAppSampleApp';

type Docs = Record<string, Record<string, unknown>>;

const NOW = Date.now();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const ROSTER_P1 = 'pg-roster-p1';
const ROSTER_P3 = 'pg-roster-p3';

const rosterOf = (
  id: string,
  cls: { id: string; name: string },
  students: MockStudent[]
): ClassRoster => ({
  id,
  name: cls.name,
  driveFileId: null,
  studentCount: students.length,
  createdAt: NOW - 60 * DAY,
  origin: 'classlink',
  classlinkClassId: cls.id,
  students: students.map((s, i) => ({
    id: s.uid,
    firstName: s.givenName,
    lastName: s.familyName,
    pin: String(2001 + i),
  })),
});

const STATES_MANIFEST: MiniAppManifest = {
  questions: [
    { id: 's1', type: 'short', prompt: 'Which state is shaped like a mitten?' },
    { id: 's2', type: 'mc', prompt: 'What is the capital of Minnesota?' },
    { id: 's3', type: 'short', prompt: 'Which state borders Lake Superior?' },
    { id: 's4', type: 'tf', prompt: 'Iowa is north of Minnesota' },
  ],
};
const STATES_RIGHT = ['Michigan', 'Saint Paul', 'Wisconsin', 'false'];
const STATES_WRONG = ['Ohio', 'Minneapolis', 'Illinois', 'true'];
const PIZZA_RIGHT = ['3/4', 15, 'true', 'numerator', '3 of 8 slices'];
const PIZZA_WRONG = ['2/3', 12, 'false', 'denominator', '2 of 8 slices'];

const STATES_HTML = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;font-family:Lexend,system-ui,sans-serif;background:#f0fdf4;color:#1e293b;padding:20px}
h1{margin:0 0 12px;font-size:22px}.q{background:#fff;border:1px solid #bbf7d0;border-radius:14px;padding:14px;margin-bottom:10px}
input{font:inherit;padding:8px 12px;border:2px solid #e2e8f0;border-radius:10px}
button{margin-top:8px;padding:12px 20px;border:0;border-radius:12px;background:#2d3f89;color:#fff;font:inherit;font-weight:700}
</style></head><body><h1>Name the Midwest States</h1>
<div class="q">1. Which state is shaped like a mitten? <input id="s1"></div>
<div class="q">2. What is the capital of Minnesota? <input id="s2"></div>
<div class="q">3. Which state borders Lake Superior? <input id="s3"></div>
<div class="q">4. True or false: Iowa is north of Minnesota. <input id="s4"></div>
<button data-spart-submit>Submit</button>
<script>document.querySelector('[data-spart-submit]').onclick=function(){if(!window.SpartBoard)return;
SpartBoard.submit({items:['s1','s2','s3','s4'].map(function(id){return{id:id,answer:document.getElementById(id).value}})});};</script>
</body></html>`;

interface SampleAssignment {
  id: string;
  appId: string;
  appTitle: string;
  appHtml: string;
  name: string;
  status: 'active' | 'ended';
  rosters: string[];
  classes: { id: string; name: string; students: MockStudent[] }[];
  /** How many of the targeted students have submitted. */
  submitted: number;
  /** Scored apps keep attempts and a best score; the rest only record that a student finished. */
  scored?: {
    manifest: MiniAppManifest;
    right: unknown[];
    wrong: unknown[];
    attemptLimit: number | null;
  };
  createdDaysAgo: number;
  dueInDays?: number;
}

const ASSIGNMENTS: SampleAssignment[] = [
  {
    id: 'pg-ma-pizza',
    appId: 'fraction-pizza',
    appTitle: 'Fraction Pizza',
    appHtml: FRACTION_PIZZA_HTML,
    name: 'Fraction Pizza check',
    status: 'active',
    rosters: [ROSTER_P1, ROSTER_P3],
    classes: [
      { ...PERIOD_1, students: PERIOD_1_STUDENTS },
      { ...PERIOD_3, students: PERIOD_3_STUDENTS },
    ],
    submitted: 17,
    scored: {
      manifest: FRACTION_PIZZA_MANIFEST,
      right: PIZZA_RIGHT,
      wrong: PIZZA_WRONG,
      attemptLimit: 3,
    },
    createdDaysAgo: 0,
    dueInDays: 2,
  },
  {
    id: 'pg-ma-tiles',
    appId: 'fraction-tiles',
    appTitle: 'Fraction Tiles',
    appHtml:
      '<!doctype html><body style="font-family:sans-serif;padding:16px"><h2>Fraction Tiles</h2><button>Add a tile</button></body>',
    name: 'Fraction Tiles warm-up',
    status: 'active',
    rosters: [ROSTER_P3],
    classes: [{ ...PERIOD_3, students: PERIOD_3_STUDENTS }],
    submitted: 6,
    createdDaysAgo: 1,
  },
  {
    id: 'pg-ma-states',
    appId: 'map-states',
    appTitle: 'Name the Midwest States',
    appHtml: STATES_HTML,
    name: 'Midwest States review',
    status: 'ended',
    rosters: [ROSTER_P1],
    classes: [{ ...PERIOD_1, students: PERIOD_1_STUDENTS }],
    submitted: 13,
    scored: {
      manifest: STATES_MANIFEST,
      right: STATES_RIGHT,
      wrong: STATES_WRONG,
      attemptLimit: 2,
    },
    createdDaysAgo: 6,
  },
];

// Scores spread out: most students get most questions, a few struggle.
const isRight = (student: number, question: number, attempt: number): boolean =>
  (student * 3 + question * 5 + attempt * 2) % 7 > [-1, 0, 1, 2][student % 4];

const attemptsOf = (student: number, limit: number | null): number => {
  const want = student % 5 === 0 ? 3 : student % 3 === 0 ? 2 : 1;
  return limit === null ? want : Math.min(want, limit);
};

const assignmentDocs = (a: SampleAssignment): Docs => {
  const docs: Docs = {};
  const sessionId = `${a.id}-session`;
  const created = NOW - a.createdDaysAgo * DAY - 50 * MIN;
  const ended = a.status === 'ended';
  // Each class runs on its own gate, as an assignment made today does.
  const periodAccess: Record<string, PeriodAccess> = Object.fromEntries(
    a.classes.map((c, i) => [
      c.id,
      {
        state: ended ? 'closed' : 'open',
        openAt: null,
        closeAt: null,
        bellPeriodId: null,
        verified: true,
        label: c.name,
        rosterId: a.rosters[i],
        openedAt: created,
        ...(ended ? { closedAt: created + DAY, pausedAt: created + DAY } : {}),
      },
    ])
  );
  const gate = { accessMode: 'assignment' as const, periodAccess };
  const session: MiniAppSession = {
    id: sessionId,
    appId: a.appId,
    appTitle: a.appTitle,
    appHtml: a.appHtml,
    teacherUid: HARNESS_UID,
    assignmentName: a.name,
    status: a.status,
    createdAt: created,
    ...gate,
    ...(ended ? { endedAt: created + DAY } : {}),
    classIds: a.classes.map((c) => c.id),
    rosterIds: a.rosters,
    submissionsEnabled: true,
    mode: 'submissions',
    assignmentId: a.id,
    ...(a.dueInDays ? { dueAt: NOW + a.dueInDays * DAY } : {}),
    ...(a.scored
      ? {
          resultsVersion: 2 as const,
          attemptLimit: a.scored.attemptLimit,
          showCorrectAnswers: true,
          manifest: a.scored.manifest,
        }
      : {}),
  };
  docs[`mini_app_sessions/${sessionId}`] = { ...session };
  const assignment: MiniAppAssignment = {
    id: a.id,
    sessionId,
    appId: a.appId,
    appTitle: a.appTitle,
    assignmentName: a.name,
    teacherUid: HARNESS_UID,
    status: ended ? 'inactive' : 'active',
    createdAt: created,
    ...gate,
    updatedAt: created + 30 * MIN,
    rosterIds: a.rosters,
    submissionsEnabled: true,
    mode: 'submissions',
    ...(a.dueInDays ? { dueAt: NOW + a.dueInDays * DAY } : {}),
    ...(a.scored ? { resultsVersion: 2 as const } : {}),
  };
  docs[userPath(`miniapp_assignments/${a.id}`)] = { ...assignment };

  const students = a.classes.flatMap((c) => c.students);
  students.slice(0, a.submitted).forEach((student, s) => {
    const submittedAt = created + (8 + s * 2) * MIN;
    const path = `mini_app_sessions/${sessionId}/submissions/${student.uid}`;
    if (!a.scored) {
      docs[path] = {
        submittedAt,
        studentUid: student.uid,
        payload: { completed: true },
      };
      return;
    }
    const { manifest, right, wrong, attemptLimit } = a.scored;
    const graded = manifest.questions.filter((q) => q.type !== 'other');
    const count = attemptsOf(s, attemptLimit);
    let best: MiniAppBestAttempt | null = null;
    let lastItems: { id: string; answer: unknown }[] = [];
    for (let n = 1; n <= count; n++) {
      const at = submittedAt - (count - n) * 6 * MIN;
      const items = manifest.questions.map((q, i) => {
        const ok = isRight(s, i, n);
        return {
          id: q.id,
          answer: ok ? right[i] : wrong[i],
          ...(q.type === 'other'
            ? { correct: null, earned: 0, points: 0 }
            : { correct: ok, earned: ok ? 1 : 0, points: 1 }),
        };
      });
      const score = items.filter((it) => it.correct === true).length;
      docs[`${path}/attempts/${n}`] = {
        attemptNo: n,
        submittedAt: at,
        score,
        maxScore: graded.length,
        gradedBy: 'server',
        items,
      };
      if (!best || score >= best.score)
        best = {
          score,
          maxScore: graded.length,
          attemptNo: n,
          gradedBy: 'server',
          items: items
            .filter((it) => it.correct !== null)
            .map((it) => ({
              id: it.id,
              correct: it.correct === true,
              by: 'server' as const,
            })),
        };
      lastItems = items.map((it) => ({ id: it.id, answer: it.answer }));
    }
    docs[path] = {
      submittedAt,
      studentUid: student.uid,
      payload: { items: lastItems },
      attemptCount: count,
      best,
      lastSubmittedAt: submittedAt,
    };
  });
  return docs;
};

/** The Mini Apps widget's library, assignments and class work, so its buttons open every teacher view. */
export const miniAppLiveData = (): LiveData => {
  const firestoreDocs: Docs = {
    // The library's first app is the scored one, with its questions and answer key.
    [userPath('miniapps/fraction-pizza')]: {
      id: 'fraction-pizza',
      title: 'Fraction Pizza',
      html: FRACTION_PIZZA_HTML,
      createdAt: Date.UTC(2026, 8, 1),
      order: 0,
      collectsResults: true,
      manifest: FRACTION_PIZZA_MANIFEST,
      submitCheck: { len: FRACTION_PIZZA_HTML.length, submits: true },
    },
    [userPath('mini_app_keys/fraction-pizza')]: { ...FRACTION_PIZZA_KEY },
    [userPath('miniapps/map-states')]: {
      id: 'map-states',
      title: 'Name the Midwest States',
      html: STATES_HTML,
      createdAt: Date.UTC(2026, 8, 5),
      order: 4,
      collectsResults: true,
      manifest: STATES_MANIFEST,
      submitCheck: { len: STATES_HTML.length, submits: true },
    },
    [userPath('mini_app_keys/map-states')]: {
      questions: {
        s1: { accepted: ['Michigan'] },
        s2: { correct: 'Saint Paul' },
        s3: { accepted: ['Wisconsin', 'Michigan', 'Minnesota'] },
        s4: { correct: 'false' },
      },
    },
  };
  for (const a of ASSIGNMENTS) Object.assign(firestoreDocs, assignmentDocs(a));
  return {
    firestoreDocs,
    driveFiles: {},
    rosters: [
      rosterOf(ROSTER_P1, PERIOD_1, PERIOD_1_STUDENTS),
      rosterOf(ROSTER_P3, PERIOD_3, PERIOD_3_STUDENTS),
    ],
    // Monitor and Results, and the assignment page that holds them, are admin previews.
    features: ['mini-app-results', 'assignment-page'],
    // A running app hides the widget's buttons, so the widget starts on its library.
    config: { activeApp: null },
  };
};
