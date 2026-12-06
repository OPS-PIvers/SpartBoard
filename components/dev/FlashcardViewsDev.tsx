// DEV-only: Flashcards' monitor, results, Present and student screens on sample data, for the Playground.

import React, { useMemo, useState } from 'react';
import type {
  FlashcardAssignment,
  FlashcardCard,
  FlashcardCardProgress,
  FlashcardProgress,
  FlashcardSession,
  FlashcardSet,
  FlashcardSpeakProgress,
  FlashcardSpeakReference,
} from '@/types';
import type { FlashcardResultRecord } from '@/utils/flashcardResults';
import { normalizeFlashcardsSpeakAdminConfig } from '@/config/flashcardsSpeakAdmin';
import {
  buildSpeakStamp,
  speakCardsFor,
} from '@/components/widgets/Flashcards/utils/flashcardAssign';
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

const NOW = Date.now();
const MIN = 60_000;
const DAY = 86_400_000;
const noop = (): void => undefined;
const resolved = (): Promise<void> => Promise.resolve();

// Spanish words with the sounds Speak marks, as sound:letters pairs.
const WORDS: Array<[string, string, string]> = [
  ['manzana', 'apple', 'm:m a:a n:n s:z a:a n:n a:a'],
  ['pan', 'bread', 'p:p a:a n:n'],
  ['queso', 'cheese', 'k:qu e:e s:s o:o'],
  ['leche', 'milk', 'l:l e:e tʃ:ch e:e'],
  ['agua', 'water', 'a:a ɣ:g u:u a:a'],
  ['arroz', 'rice', 'a:a r:rr o:o s:z'],
  ['pollo', 'chicken', 'p:p o:o ʝ:ll o:o'],
  ['pescado', 'fish', 'p:p e:e s:s k:c a:a ð:d o:o'],
  ['huevo', 'egg', 'w:hu e:e β:v o:o'],
  ['naranja', 'orange', 'n:n a:a ɾ:r a:a n:n x:j a:a'],
  ['fresa', 'strawberry', 'f:f ɾ:r e:e s:s a:a'],
  ['zanahoria', 'carrot', 's:z a:a n:n a:ah o:o ɾ:r i:i a:a'],
  ['cebolla', 'onion', 's:c e:e b:b o:o ʝ:ll a:a'],
  ['tomate', 'tomato', 't:t o:o m:m a:a t:t e:e'],
  ['galleta', 'cookie', 'ɡ:g a:a ʝ:ll e:e t:t a:a'],
  ['jugo', 'juice', 'x:j u:u ɣ:g o:o'],
  ['carne', 'meat', 'k:c a:a ɾ:r n:n e:e'],
  ['sopa', 'soup', 's:s o:o p:p a:a'],
  ['ensalada', 'salad', 'e:e n:n s:s a:a l:l a:a ð:d a:a'],
  ['mantequilla', 'butter', 'm:m a:a n:n t:t e:e k:qu i:i ʝ:ll a:a'],
];

const speakRef = (spelled: string): FlashcardSpeakReference => {
  const sounds = spelled.split(' ').map((pair) => pair.split(':'));
  const letterSpans: number[] = [];
  let at = 0;
  for (const [, letters] of sounds) {
    letterSpans.push(at, at + letters.length);
    at += letters.length;
  }
  return {
    dialect: 'es-419',
    tokens: sounds.map(([token]) => token),
    stress: [0],
    letterSpans,
  };
};

const CARDS: FlashcardCard[] = WORDS.map(([term, definition, sounds]) => ({
  id: `card-${term}`,
  term,
  definition,
  speak: { term, refs: [speakRef(sounds)], g2pVersion: 'dev', status: 'ready' },
}));

const SET: FlashcardSet = {
  id: 'pg-food-set',
  title: 'Spanish: food and drink',
  description: '',
  termLanguage: 'es-MX',
  definitionLanguage: 'en-US',
  cards: CARDS,
  speak: {
    dialects: ['es-419'],
    preset: 'beginner',
    strict: false,
    groups: {},
    attempts: 3,
    example: false,
  },
  folderId: null,
  createdAt: NOW - 30 * DAY,
  updatedAt: NOW - 2 * DAY,
};

const SPEAK_STAMP = buildSpeakStamp(
  SET,
  true,
  normalizeFlashcardsSpeakAdminConfig({ attempts: 3, unclearConfidence: 0.5 }),
  true
);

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

// Common wrong answers, so the card results read like a real class.
const WRONG: Record<string, string> = {
  'card-manzana': 'orange',
  'card-queso': 'cake',
  'card-arroz': 'beans',
  'card-pescado': 'chicken',
  'card-naranja': 'apple',
  'card-zanahoria': 'potato',
  'card-cebolla': 'garlic',
  'card-galleta': 'cake',
  'card-mantequilla': 'jam',
  'card-huevo': 'bread',
};

// Most students miss a few cards; every sixth one is still struggling.
const missFor = (student: number, card: number): boolean =>
  (student * 7 + card * 3) % 11 < (student % 6 === 5 ? 6 : (student % 4) + 1);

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

// 17 submitted (two with open flags), 6 working (one hand up, one idle), 3 opened but not started.
const checkResults = (): FlashcardResultRecord[] =>
  STUDENTS.map(({ uid, classId }, s) => {
    if (s >= 23)
      return {
        studentUid: uid,
        classId,
        studyMs: 0,
        lastActiveAt: NOW - 20 * MIN,
      };
    const answerLog = CARDS.map((card, c) => {
      const miss = missFor(s, c);
      return {
        cardId: card.id,
        response: miss ? (WRONG[card.id] ?? '') : card.definition,
        correct: !miss,
        attempts: miss ? 2 : 1,
      };
    });
    if (s >= 17) {
      const answered = 6 + (s - 17) * 2;
      return {
        studentUid: uid,
        classId,
        studyMs: answered * 40_000,
        lastActiveAt: s === 22 ? NOW - 6 * MIN : NOW - 20_000,
        checkLog: Object.fromEntries(
          answerLog
            .slice(0, answered)
            .map((entry) => [
              entry.cardId,
              { response: entry.response, attempts: 1, done: true },
            ])
        ),
        ...(s === 18 ? { handRaisedAt: NOW - 90_000 } : {}),
        ...(s === 20 ? { tabSwitchWarnings: 1 } : {}),
      };
    }
    const score = answerLog.filter((entry) => entry.correct).length;
    return {
      studentUid: uid,
      classId,
      studyMs: 9 * MIN + s * 23_000,
      lastActiveAt: NOW - (30 - s) * MIN,
      submittedAt: NOW - (30 - s) * MIN,
      score,
      total: CARDS.length,
      answerLog,
      completedAttempts: s % 5 === 0 ? 2 : 1,
      ...(s === 2
        ? { flags: [{ cardId: 'card-queso', response: 'the cheese' }] }
        : s === 9
          ? {
              flags: [
                { cardId: 'card-huevo', response: 'eggs' },
                { cardId: 'card-galleta', response: 'biscuit', accepted: true },
              ],
            }
          : {}),
    };
  });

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

const cardProgress = (s: number, c: number): FlashcardCardProgress => {
  // The first four students have mastered every card.
  const level =
    s < 4 ? 4 : Math.max(0, Math.min(4, ((s * 5 + c * 3) % 7) - (c % 3)));
  return {
    s: level as FlashcardCardProgress['s'],
    due: NOW + level * DAY,
    c: level + 1,
    w: missFor(s, c) ? 2 : (c + s) % 4 === 0 ? 1 : 0,
  };
};

const speakProgress = (s: number, c: number): FlashcardSpeakProgress => {
  const base = cardProgress(s + 3, c);
  const best = 55 + ((s * 11 + c * 7) % 45);
  return {
    ...base,
    best,
    last: Math.max(30, best - (c % 3) * 12),
    tries: 1 + (c % 3),
  };
};

const SPEAK_SOUNDS = ['ɾ', 'r', 'x', 'ʝ', 'β', 'ð', 'ɣ', 'tʃ', 'e', 'o'];

// 22 studying across modes, 4 opened the set but not started.
const studyResults = (): FlashcardResultRecord[] =>
  STUDENTS.map(({ uid, classId }, s) => {
    if (s >= 22)
      return { studentUid: uid, classId, studyMs: 0, lastActiveAt: NOW - DAY };
    const reach = s < 4 ? CARDS.length : 8 + ((s * 3) % 13);
    const speaks = s % 3 !== 2;
    return {
      studentUid: uid,
      classId,
      round: 2 + (s % 4),
      studyMs: (12 + s * 3) * MIN,
      lastActiveAt: NOW - (s % 6) * 7 * MIN,
      modesUsed: speaks
        ? ['flashcards', 'write', 'speak']
        : ['flashcards', 'test'],
      cards: Object.fromEntries(
        CARDS.slice(0, reach).map((card, c) => [card.id, cardProgress(s, c)])
      ),
      tests: [
        { at: NOW - 2 * DAY, count: 20, score: 11 + (s % 6) },
        { at: NOW - DAY, count: 20, score: 14 + (s % 6) },
      ],
      ...(speaks
        ? {
            speak: Object.fromEntries(
              CARDS.slice(0, reach - 2).map((card, c) => [
                card.id,
                speakProgress(s, c),
              ])
            ),
            speakSounds: Object.fromEntries(
              SPEAK_SOUNDS.map((token, t) => [
                token,
                {
                  n: 6 + ((s + t) % 9),
                  m: t < 3 ? 2 + ((s + t) % 4) : (s + t) % 3,
                  f: t === 1 ? 1 + (s % 2) : 0,
                },
              ])
            ),
          }
        : {}),
    };
  });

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
    () => (session.kind === 'check' ? checkResults() : studyResults()),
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
const studentLog = () => checkResults()[STUDENT].answerLog ?? [];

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
    const result = checkResults()[STUDENT];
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
