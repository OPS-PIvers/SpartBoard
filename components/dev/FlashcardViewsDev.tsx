// DEV-only: Flashcards' monitor, results, Present and student screens on sample data, for the Playground.

import React, { useMemo, useState } from 'react';
import type {
  FlashcardAssignment,
  FlashcardProgress,
  FlashcardSession,
} from '@/types';
import type { FlashcardResultRecord } from '@/utils/flashcardResults';
import { speakCardsFor } from '@/components/widgets/Flashcards/utils/flashcardAssign';
import { FlashcardMonitor } from '@/components/widgets/Flashcards/results/FlashcardMonitor';
import { FlashcardResultsScreen } from '@/components/widgets/Flashcards/results/FlashcardResultsScreen';
import { ClassPicker } from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import { AssignmentPageViews } from '@/components/common/library/assigned/AssignmentPageViews';
import { LaunchedBySubTag } from '@/components/common/sessionViews/LaunchedBySubTag';
import {
  LocalFlashcardAdapter,
  MemoryFlashcardAdapter,
} from '@/components/flashcards/adapters';
import { FlashcardPlayer } from '@/components/flashcards/FlashcardPlayer';
import { FlashcardCheckResults } from '@/components/flashcards/FlashcardCheckResults';
import {
  FlashcardAssignmentFrame,
  FlashcardCheckBar,
} from '@/components/flashcards/FlashcardAssignmentPage';
import {
  formatStudentName,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { lastFirst } from '@/utils/studentName';
import {
  CARDS,
  SET,
  SPEAK_STAMP,
  cardProgress,
  checkResults,
  studyResults,
} from './flashcardSampleData';

const NOW = Date.now();
const MIN = 60_000;
const DAY = 86_400_000;
const noop = (): void => undefined;
const resolved = (): Promise<void> => Promise.resolve();

const CLASSES: Record<string, string> = {
  'pg-p2': 'Period 2 Spanish I',
  'pg-p3': 'Period 3 Spanish I',
};

// Roster-style names: long hyphenated surnames, a one-letter first name and non-Latin scripts.
const NAMES: Array<[string, string, string]> = [
  ['Avery', 'Johnson', 'pg-p2'],
  ['Mateo', 'García', 'pg-p2'],
  ['Priya', 'Raman', 'pg-p2'],
  ['Jordan', 'Lee', 'pg-p2'],
  ['Sofia', 'Martinez-Okonkwo', 'pg-p2'],
  ['Elijah', 'Brooks', 'pg-p2'],
  ['Hana', 'Sato', 'pg-p2'],
  ['J', 'Ng', 'pg-p2'],
  ['Maximiliano', 'Fernandez-Castellanos-Whitfield', 'pg-p2'],
  ['Olivia', 'Nguyen', 'pg-p2'],
  ['Liam', "O'Connor", 'pg-p2'],
  ['Amara', 'Diallo', 'pg-p2'],
  ['Noah', 'Peterson', 'pg-p2'],
  ['Zoe', 'Kowalski', 'pg-p3'],
  ['Ethan', 'Andersen', 'pg-p3'],
  ['Isabella', 'Rossi', 'pg-p3'],
  ['Lucas', 'Schmidt', 'pg-p3'],
  ['Mia', 'Hernández', 'pg-p3'],
  ['Aiden', 'Walsh', 'pg-p3'],
  ['Chloe', 'Dubois', 'pg-p3'],
  ['Yusuf', 'Hassan', 'pg-p3'],
  ['Emma', 'Lindqvist', 'pg-p3'],
  ['Benjamin', 'Okafor-Larsen', 'pg-p3'],
  ['美咲', '田中', 'pg-p3'],
  ['Grace', 'Thompson', 'pg-p3'],
  ['Daniel', 'Kim', 'pg-p3'],
];

const STUDENTS = NAMES.map(([givenName, familyName, classId], i) => ({
  uid: `pg-student-${i + 1}`,
  name: { givenName, familyName } satisfies StudentName,
  classId,
}));
const BY_UID = new Map(STUDENTS.map((s) => [s.uid, s.name]));
const nameFor = (uid: string): string => formatStudentName(BY_UID.get(uid));
const sortNameFor = (uid: string): string => lastFirst(BY_UID.get(uid));
const classLabelFor = (classId: string): string => CLASSES[classId] ?? classId;

const CHECK_SESSION: FlashcardSession = {
  id: 'pg-fc-check',
  teacherUid: 'pg-teacher',
  setId: SET.id,
  title: 'Food and drink check',
  kind: 'check',
  checkMode: 'write',
  lockedSettings: {
    showFirst: 'term',
    shuffle: true,
    favoritesOnly: false,
    hideMastered: false,
    strict: false,
    testTypes: ['fib'],
    testCount: 'all',
  },
  rules: {
    attemptLimit: 2,
    sessionOptions: {
      handRaiseEnabled: true,
      tabWarningsEnabled: true,
      timeLimitMinutes: 20,
    },
  },
  scoreVisibility: 'score-responses-and-answers',
  termLanguage: SET.termLanguage,
  definitionLanguage: SET.definitionLanguage,
  cards: CARDS,
  classIds: Object.keys(CLASSES),
  status: 'active',
  dueAt: NOW + 2 * DAY,
  createdAt: NOW - 45 * MIN,
};

const STUDY_SESSION: FlashcardSession = {
  id: 'pg-fc-study',
  teacherUid: 'pg-teacher',
  setId: SET.id,
  title: SET.title,
  kind: 'study',
  missedCards: true,
  studySettings: {
    showFirst: 'term',
    shuffle: true,
    strict: false,
    testTypes: ['mc', 'fib'],
    locked: false,
  },
  ...(SPEAK_STAMP ? { speak: SPEAK_STAMP } : {}),
  termLanguage: SET.termLanguage,
  definitionLanguage: SET.definitionLanguage,
  cards: speakCardsFor(CARDS, SPEAK_STAMP),
  classIds: Object.keys(CLASSES),
  status: 'active',
  dueAt: NOW + 5 * DAY,
  createdAt: NOW - 3 * DAY,
};

const assignmentFor = (session: FlashcardSession): FlashcardAssignment => ({
  id: session.id,
  sessionId: session.id,
  setId: SET.id,
  setTitle: session.title,
  teacherUid: session.teacherUid,
  kind: session.kind,
  ...(session.checkMode ? { checkMode: session.checkMode } : {}),
  status: 'active',
  classIds: session.classIds,
  createdAt: session.createdAt,
  updatedAt: session.createdAt,
});

const testsFor = (results: FlashcardResultRecord[]) =>
  Object.fromEntries(results.map((r) => [r.studentUid, r.tests ?? []]));

const classIdsOf = (results: FlashcardResultRecord[]): string[] =>
  [...new Set(results.map((r) => r.classId ?? ''))].filter(Boolean).sort();

/** The teacher's assignment page as the widget opens it: Students and Results with a class picker. */
const AssignmentPage: React.FC<{
  session: FlashcardSession;
  initial: 'monitor' | 'results';
}> = ({ session, initial }) => {
  const [screen, setScreen] = useState(initial);
  const [classId, setClassId] = useState<string | null>(null);
  const [prefs, setPrefs] = useState({});
  const all = useMemo(
    () =>
      session.kind === 'check'
        ? checkResults(STUDENTS)
        : studyResults(STUDENTS),
    [session.kind]
  );
  const results = classId ? all.filter((r) => r.classId === classId) : all;
  const assignment = assignmentFor(session);
  const isCheck = session.kind === 'check';
  const classControls = (
    <ClassPicker
      names={classIdsOf(all)}
      labelFor={classLabelFor}
      selected={classId ?? ''}
      onSelect={(id) => setClassId(id || null)}
      status="active"
    />
  );
  const pageViews = isCheck ? (
    <AssignmentPageViews
      view={screen === 'monitor' ? 'students' : 'results'}
      onView={(next) => {
        setClassId(null);
        setScreen(next === 'students' ? 'monitor' : 'results');
      }}
      tourWidgetType="flashcards"
    />
  ) : undefined;
  const launchedBy = assignment.launchedBy ? (
    <LaunchedBySubTag
      launchedBy={assignment.launchedBy}
      at={assignment.createdAt}
    />
  ) : null;

  if (isCheck && screen === 'results')
    return (
      <FlashcardResultsScreen
        assignment={assignment}
        session={session}
        results={results}
        nameFor={nameFor}
        sortNameFor={sortNameFor}
        classLabelFor={classLabelFor}
        exportNames={BY_UID}
        speakLanguage={null}
        onBack={noop}
        classControls={classControls}
        launchedBy={launchedBy}
        pageViews={pageViews}
        addToast={noop}
        studentResultsActions={{
          publish: (keys) =>
            Promise.resolve({ responsesUpdated: keys.length, skipped: 0 }),
          hide: resolved,
          clear: resolved,
        }}
        onUnlockResults={resolved}
        classVisibility="score-responses-and-answers"
      />
    );
  return (
    <FlashcardMonitor
      assignment={assignment}
      session={session}
      results={results}
      tests={testsFor(results)}
      nameFor={nameFor}
      sortNameFor={sortNameFor}
      now={NOW}
      speakLanguage={session.speak ? 'es' : null}
      onBack={noop}
      onResetStudent={noop}
      onClearHand={noop}
      onResolveFlag={resolved}
      letInFor={() => undefined}
      onEnd={resolved}
      onEditSettings={noop}
      classControls={classControls}
      pageViews={pageViews}
      launchedBy={launchedBy}
      prefs={prefs}
      onUpdatePrefs={(updates) => setPrefs((cur) => ({ ...cur, ...updates }))}
    />
  );
};

export const FlashcardMonitorScene: React.FC = () => (
  <AssignmentPage session={CHECK_SESSION} initial="monitor" />
);

export const FlashcardStudyMonitorScene: React.FC = () => (
  <AssignmentPage session={STUDY_SESSION} initial="monitor" />
);

export const FlashcardResultsScene: React.FC = () => (
  <AssignmentPage session={CHECK_SESSION} initial="results" />
);

// Marks like the tracked student page, with no Reset and nothing saved to the browser.
class SampleStudentAdapter extends LocalFlashcardAdapter {
  override readonly canReset = false;
  protected override persist(): void {
    return undefined;
  }
}

const studentState = (s: number) => ({
  cards: Object.fromEntries(
    CARDS.slice(0, 14).map((card, c) => [card.id, cardProgress(s, c)])
  ),
  starred: ['card-zanahoria', 'card-mantequilla', 'card-cebolla'],
  round: 3,
});

/** Present on the board: the set big on the projector. */
export const FlashcardPresentScene: React.FC = () => {
  const [adapter] = useState(() => new MemoryFlashcardAdapter());
  return (
    <FlashcardPlayer
      cards={CARDS}
      termLanguage={SET.termLanguage}
      definitionLanguage={SET.definitionLanguage}
      adapter={adapter}
      allowedModes={['flashcards']}
      theme="present"
      seed="playground-present"
      initialSettings={{ showFirst: 'term', shuffle: false }}
      onSettingsChange={noop}
      onTextZoomChange={noop}
    />
  );
};

/** A student studying the assigned set, partway through. */
export const FlashcardStudentScene: React.FC = () => {
  const [adapter] = useState(
    () => new SampleStudentAdapter('playground.study', studentState(6))
  );
  return (
    <FlashcardAssignmentFrame
      title={STUDY_SESSION.title}
      isCheck={false}
      banner={null}
    >
      <FlashcardPlayer
        cards={STUDY_SESSION.cards}
        termLanguage={STUDY_SESSION.termLanguage}
        definitionLanguage={STUDY_SESSION.definitionLanguage}
        adapter={adapter}
        seed="playground-study"
        speak={STUDY_SESSION.speak}
        studySettings={STUDY_SESSION.studySettings}
        testQuestionBar
        missedCards
      />
    </FlashcardAssignmentFrame>
  );
};

const STUDENT = 5;
const studentLog = () => checkResults(STUDENTS)[STUDENT].answerLog ?? [];

/** A student partway through the Check, with the clock running and Raise hand on. */
export const FlashcardStudentCheckScene: React.FC = () => {
  const [adapter] = useState(
    () => new SampleStudentAdapter('playground.check')
  );
  const [hand, setHand] = useState(false);
  const [deadline] = useState(() => Date.now() + 12 * MIN + 40_000);
  const checkLog = useMemo(
    () =>
      Object.fromEntries(
        studentLog()
          .slice(0, 9)
          .map((entry) => [
            entry.cardId,
            { response: entry.response, attempts: 1, done: true },
          ])
      ),
    []
  );
  return (
    <FlashcardAssignmentFrame title={CHECK_SESSION.title} isCheck banner={null}>
      <div className="relative flex h-full flex-col">
        <FlashcardCheckBar
          deadline={deadline}
          handOn
          handRaised={hand}
          onToggleHand={() => setHand((on) => !on)}
        />
        <div className="min-h-0 flex-1">
          <FlashcardPlayer
            cards={CHECK_SESSION.cards}
            termLanguage={CHECK_SESSION.termLanguage}
            definitionLanguage={CHECK_SESSION.definitionLanguage}
            adapter={adapter}
            seed="playground-check"
            testQuestionBar
            lockedSettings={CHECK_SESSION.lockedSettings}
            check={{
              mode: 'write',
              initialCheckLog: checkLog,
              submitting: false,
              onSubmit: noop,
            }}
          />
        </div>
      </div>
    </FlashcardAssignmentFrame>
  );
};

/** A student's own Check results once scores are shown. */
export const FlashcardStudentResultsScene: React.FC = () => {
  const progress = useMemo<FlashcardProgress>(() => {
    const result = checkResults(STUDENTS)[STUDENT];
    return {
      cards: {},
      starred: [],
      round: 1,
      classId: result.classId ?? '',
      studyMs: result.studyMs ?? 0,
      modesUsed: ['write'],
      tests: [],
      lastActiveAt: result.lastActiveAt ?? NOW,
      submittedAt: result.submittedAt,
      score: result.score,
      total: result.total,
      answerLog: result.answerLog,
      completedAttempts: 1,
    };
  }, []);
  return (
    <FlashcardAssignmentFrame title={CHECK_SESSION.title} isCheck banner={null}>
      <FlashcardCheckResults
        session={{ ...CHECK_SESSION, scorePublishedAt: NOW - 5 * MIN }}
        progress={progress}
        progressDocPath={null}
        onTryAgain={resolved}
      />
    </FlashcardAssignmentFrame>
  );
};
