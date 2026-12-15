// DEV-only: Mini Apps' monitor, student and Try as student screens on sample data, for the Playground.

import React, { useState } from 'react';
import type {
  MiniAppSession,
  PublishedMiniAppResult,
  QuizResultsOverride,
} from '@/types';
import { MiniAppSubmissionsMonitor } from '@/components/widgets/MiniApp/components/MiniAppSubmissionsMonitor';
import { MiniAppTryAsStudent } from '@/components/widgets/MiniApp/components/MiniAppTryAsStudent';
import {
  MiniAppResultsView,
  type MiniAppAttemptView,
  type MiniAppResultRow,
} from '@/components/widgets/MiniApp/components/MiniAppResultsView';
import { AssignmentPageViews } from '@/components/common/library/assigned/AssignmentPageViews';
import { AppViewer } from '@/components/miniApp/MiniAppStudentApp';
import { MiniAppPublishedResults } from '@/components/miniApp/MiniAppPublishedResults';
import {
  formatStudentName,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';
import {
  FRACTION_PIZZA_HTML as HTML,
  FRACTION_PIZZA_KEY as ANSWER_KEY,
  FRACTION_PIZZA_MANIFEST as MANIFEST,
} from './miniAppSampleApp';

const NOW = Date.now();
const MIN = 60_000;
const noop = (): void => undefined;

const TITLE = 'Fraction Pizza';

const SESSION: MiniAppSession = {
  id: 'pg-miniapp-session',
  appId: 'pg-fraction-pizza',
  appTitle: TITLE,
  appHtml: HTML,
  teacherUid: 'pg-teacher',
  assignmentName: 'Fractions check, period 3',
  status: 'active',
  createdAt: NOW - 50 * MIN,
  classIds: ['pg-p3', 'pg-p5'],
  submissionsEnabled: true,
  mode: 'submissions',
  resultsVersion: 2,
  attemptLimit: 3,
  manifest: MANIFEST,
};

const NAMES: Array<[string, string]> = [
  ['Ava', 'Martinez'],
  ['Benjamin', 'Okonkwo-Larsen'],
  ['Chloe', 'Nguyen'],
  ['Diego', 'Ramos'],
  ['Elena', 'Fitzgerald-Whitaker'],
  ['Farah', 'Siddiqui'],
  ['Gabriel', 'Moreau'],
  ['Hiroshi', 'Tanaka'],
  ['Isla', 'MacLeod'],
  ['J', 'Ng'],
  ['Kofi', 'Mensah'],
  ['Lena', 'Novak'],
  ['Marcus', 'Bell'],
  ['Nadia', 'Petrova'],
  ['Owen', 'Fischer'],
  ['Paloma', 'Reyes'],
  ['Quinn', 'Harper'],
  ['Rania', 'Haddad'],
  ['Samuel', 'Achterberg-Montgomery'],
  ['Tala', 'Begay'],
  ['Uma', 'Krishnan'],
  ['Victor', 'Lindgren'],
  ['Wren', 'Castellano'],
  ['서연', '김'],
  ['Zara', 'Ahmed'],
];

const NAME_MAP = new Map<string, StudentName>(
  NAMES.map(([givenName, familyName], i) => [
    `pg-sub-${i + 1}`,
    { givenName, familyName },
  ])
);

const ANSWERS = ['3/4', 15, 'true', 'numerator', '3 of 8 slices'];
const MISSES = ['2/3', 12, 'false', 'denominator', '2 of 8 slices'];

// 18 of 25 submitted; the rest show under Not started.
const SUBMISSIONS = NAMES.slice(0, 18).map((_, i) => {
  const items = MANIFEST.questions.map((q, n) => {
    const right = (i * 3 + n * 5) % 7 > [-1, 0, 1, 2][i % 4];
    return {
      id: q.id,
      answer: right ? ANSWERS[n] : MISSES[n],
      ...(q.type === 'other' ? {} : { correct: right }),
    };
  });
  const score = items.filter((item) => item.correct === true).length;
  return {
    id: `pg-sub-${i + 1}`,
    submittedAt: NOW - (40 - i * 2) * MIN,
    payload: { items, score, maxScore: 4, timeSpentSeconds: 240 + i * 17 },
  };
});

// Scored attempts per student: a few took the app again.
const attemptCountOf = (i: number): number =>
  i % 5 === 0 ? 3 : i % 3 === 0 ? 2 : 1;

const ROWS: MiniAppResultRow[] = SUBMISSIONS.map((sub, i) => ({
  id: sub.id,
  name: formatStudentName(NAME_MAP.get(sub.id)),
  attemptCount: attemptCountOf(i),
  best: {
    score: sub.payload.score,
    maxScore: sub.payload.maxScore,
    attemptNo: attemptCountOf(i),
    gradedBy: 'server',
    items: sub.payload.items
      .filter((item) => item.correct !== undefined)
      .map((item) => ({
        id: item.id,
        correct: item.correct === true,
        by: 'server',
      })),
  },
  lastSubmittedAt: sub.submittedAt,
  doneOnly: false,
}));

const attemptsFor = (rowId: string): Promise<MiniAppAttemptView[]> => {
  const i = SUBMISSIONS.findIndex((sub) => sub.id === rowId);
  if (i < 0) return Promise.resolve([]);
  const sub = SUBMISSIONS[i];
  const count = attemptCountOf(i);
  return Promise.resolve(
    Array.from({ length: count }, (_, n) => {
      const last = n === count - 1;
      return {
        attemptNo: n + 1,
        submittedAt: sub.submittedAt - (count - 1 - n) * 6 * MIN,
        score: last
          ? sub.payload.score
          : Math.max(0, sub.payload.score - 2 + n),
        maxScore: sub.payload.maxScore,
        gradedBy: 'server' as const,
        ...(last
          ? {
              items: sub.payload.items.map((item) => ({
                id: item.id,
                answer: item.answer,
                correct: item.correct ?? null,
                earned: item.correct === true ? 1 : 0,
                points: item.correct === undefined ? 0 : 1,
              })),
            }
          : {}),
      };
    })
  );
};

/** The teacher's assignment page: Students and Results, as the widget opens it. */
const AssignmentPage: React.FC<{ initial: 'students' | 'results' }> = ({
  initial,
}) => {
  const [view, setView] = useState(initial);
  const [overrides, setOverrides] = useState<
    Record<string, QuizResultsOverride>
  >(() =>
    ROWS[1]
      ? { [ROWS[1].id]: { mode: 'hidden', publishedAt: NOW - 5 * MIN } }
      : {}
  );
  const setFor = (keys: string[], next: QuizResultsOverride | null) =>
    setOverrides((prev) => {
      const copy = { ...prev };
      for (const key of keys) {
        if (next) copy[key] = next;
        else delete copy[key];
      }
      return copy;
    });
  const pageViews = (
    <AssignmentPageViews
      view={view}
      onView={setView}
      tourWidgetType="miniApp"
    />
  );
  if (view === 'results')
    return (
      <div className="absolute inset-0 z-overlay bg-white">
        <MiniAppResultsView
          title={SESSION.assignmentName}
          rows={ROWS}
          questions={MANIFEST.questions}
          attemptLimit={SESSION.attemptLimit ?? null}
          loadAttempts={attemptsFor}
          onBack={noop}
          onExport={() => Promise.resolve('https://docs.google.com')}
          pageViews={pageViews}
          studentResults={{
            classVisibility: 'none',
            overrideFor: (id) => overrides[id],
            addToast: noop,
            actions: {
              publish: (keys, visibility, expiresAt) => {
                setFor(keys, {
                  mode: 'shown',
                  visibility,
                  publishedAt: Date.now(),
                  expiresAt,
                });
                return Promise.resolve({
                  responsesUpdated: keys.length,
                  skipped: 0,
                });
              },
              hide: (keys) => {
                setFor(keys, { mode: 'hidden', publishedAt: Date.now() });
                return Promise.resolve();
              },
              clear: (keys) => {
                setFor(keys, null);
                return Promise.resolve();
              },
            },
          }}
        />
      </div>
    );
  return (
    <MiniAppSubmissionsMonitor
      session={SESSION}
      assignmentName={SESSION.assignmentName}
      submissions={SUBMISSIONS.map((sub, i) => ({
        ...sub,
        best: ROWS[i].best,
      }))}
      loading={false}
      error={null}
      names={NAME_MAP}
      namesLoading={false}
      namesError={false}
      orgId="orono"
      onClose={noop}
      pageViews={pageViews}
    />
  );
};

export const MiniAppMonitorScene: React.FC = () => (
  <AssignmentPage initial="students" />
);

export const MiniAppResultsScene: React.FC = () => (
  <AssignmentPage initial="results" />
);

/** The assigned app as a student opens it, with I'm Done ready. */
export const MiniAppStudentScene: React.FC = () => (
  <AppViewer session={SESSION} />
);

const PUBLISHED: PublishedMiniAppResult = {
  studentUid: 'pg-sub-2',
  visibility: 'score-responses-and-answers',
  publishedAt: NOW - 10 * MIN,
  score: 3,
  maxScore: 4,
  gradedBy: 'server',
  correctCount: 3,
  gradedCount: 4,
  items: [
    {
      id: 'q1',
      prompt: 'Which fraction is larger?',
      answer: '3/4',
      correct: true,
      correctAnswer: '3/4',
    },
    {
      id: 'q2',
      prompt: '3/4 of 20',
      answer: 12,
      correct: false,
      correctAnswer: '15',
    },
    {
      id: 'q3',
      prompt: '2/4 equals 1/2',
      answer: 'true',
      correct: true,
      correctAnswer: 'True',
    },
    {
      id: 'q4',
      prompt: 'Name the top number',
      answer: 'Numerator',
      correct: true,
      correctAnswer: 'numerator',
    },
    {
      id: 'q5',
      prompt: 'Build a pizza with 3/8 pepperoni',
      answer: '3 of 8 slices',
      correct: null,
    },
  ],
  details: { timeSpentSeconds: 312, levelReached: 4 },
};

/** A student's own results once the teacher shows scores. */
export const MiniAppStudentResultsScene: React.FC = () => (
  <MiniAppPublishedResults appTitle={TITLE} result={PUBLISHED} />
);

/** The editor's Try as student, which runs the app and grades a submit without saving it. */
const TryPreview: React.FC = () => (
  <MiniAppTryAsStudent
    title={TITLE}
    html={HTML}
    manifest={MANIFEST}
    answerKey={ANSWER_KEY}
    onClose={noop}
  />
);

const MiniAppTryDev = { title: 'Try as student', render: TryPreview };
export default MiniAppTryDev;
