// Video Activity views for the Playground on one full sample class: monitor, Present, results, Create, Settings, shared copy.

import React, { useState } from 'react';
import type {
  ClassRoster,
  VideoActivityAssignment,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
  SubShareVideoActivityView,
} from '@/types';
import { VideoActivityLiveMonitor } from '@/components/widgets/VideoActivityWidget/components/VideoActivityLiveMonitor';
import { VideoActivityLivePlayer } from '@/components/widgets/VideoActivityWidget/components/VideoActivityLivePlayer';
import { Results as VideoActivityResults } from '@/components/widgets/VideoActivityWidget/components/Results';
import { Creator } from '@/components/widgets/VideoActivityWidget/components/Creator';
import { VideoAssignmentSettingsModal } from '@/components/widgets/VideoActivityWidget/components/VideoAssignmentSettingsModal';
import { VideoActivityPreview } from '@/components/widgets/VideoActivityWidget/components/VideoActivityPreview';
import { SharedBoardItemPanel } from '@/components/sharedBoard/SharedBoardItemGate';
import {
  PERIOD_1,
  PERIOD_1_STUDENTS,
  PERIOD_3,
  PERIOD_3_STUDENTS,
  type MockStudent,
} from './playgroundClassMocks';
import { AutoClick, type AutoClickStep } from './playgroundAutoClick';

const NOW = Date.now();
const MIN = 60_000;
const noop = (): void => undefined;
const resolved = (): Promise<void> => Promise.resolve();

const TITLE = 'The Water Cycle';
const YOUTUBE_URL = 'https://www.youtube.com/watch?v=al-do-HGuIk';

const QUESTIONS: VideoActivityQuestion[] = [
  {
    id: 'wq1',
    type: 'MC',
    text: 'What makes liquid water turn into water vapor?',
    timestamp: 42,
    timeLimit: 0,
    correctAnswer: 'Heat from the sun',
    incorrectAnswers: ['Wind', 'Gravity', 'Moonlight'],
    points: 1,
  },
  {
    id: 'wq2',
    type: 'FIB',
    text: 'Water vapor cools and forms clouds through ____.',
    timestamp: 95,
    timeLimit: 0,
    correctAnswer: 'condensation',
    incorrectAnswers: [],
    points: 1,
  },
  {
    id: 'wq3',
    type: 'MA',
    text: 'Which of these are kinds of precipitation?',
    timestamp: 150,
    timeLimit: 0,
    correctAnswer: 'Rain|Snow|Hail',
    incorrectAnswers: ['Fog', 'Dew'],
    points: 2,
    allowPartialCredit: true,
  },
  {
    id: 'wq4',
    type: 'SA',
    text: 'Explain why a puddle disappears on a sunny day.',
    timestamp: 205,
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
    points: 2,
  },
  {
    id: 'wq5',
    type: 'MC',
    text: 'Where does most evaporation on Earth happen?',
    timestamp: 260,
    timeLimit: 0,
    correctAnswer: 'Oceans',
    incorrectAnswers: ['Lakes', 'Rivers', 'Glaciers'],
    points: 1,
  },
];

type Answers = Partial<Record<(typeof QUESTIONS)[number]['id'], string>>;

const RIGHT: Answers = {
  wq1: 'Heat from the sun',
  wq2: 'condensation',
  wq3: 'Rain|Snow|Hail',
  wq4: 'The sun heats the water and it evaporates into the air as water vapor.',
  wq5: 'Oceans',
};

// One answer set per student, in class order; fewer answers means still working.
const PERIOD_1_ANSWERS: Answers[] = [
  RIGHT,
  { ...RIGHT, wq2: 'evaporation', wq3: 'Rain|Snow' },
  { ...RIGHT, wq4: 'It soaks into the ground.' },
  { ...RIGHT, wq1: 'Wind', wq3: 'Rain|Fog', wq5: 'Lakes' },
  { ...RIGHT, wq4: 'The heat turns it into vapor and it goes up.' },
  { wq1: 'Heat from the sun', wq2: 'condensation', wq3: 'Rain|Snow|Hail' },
  { wq1: 'Heat from the sun', wq2: 'precipitation' },
  RIGHT,
  { ...RIGHT, wq3: 'Rain|Snow|Hail|Dew' },
  { wq1: 'Gravity' },
  {},
  { ...RIGHT, wq2: 'condensaton' },
  {},
  { ...RIGHT, wq4: 'Evaporation. Heat gives the water energy to rise.' },
];

const PERIOD_3_ANSWERS: Answers[] = [
  RIGHT,
  { ...RIGHT, wq5: 'Rivers' },
  { wq1: 'Heat from the sun', wq2: 'condensation' },
  { ...RIGHT, wq4: 'Kids splash in it.' },
  {},
  RIGHT,
  { wq1: 'Moonlight', wq2: 'clouds', wq3: 'Snow' },
  { ...RIGHT, wq3: 'Rain|Hail' },
  {},
  { ...RIGHT, wq2: 'condensation' },
];

// Written answers differ by student, as a class's really do.
const WRITTEN = [
  'The sun heats the water and it evaporates into the air as water vapor.',
  'The heat turns it into vapor and it goes up into the sky.',
  'It evaporates. The sun gives the water energy so it rises as a gas.',
  'Sunlight warms the puddle until the water turns into vapor.',
  'The water goes into the air because of the heat.',
  'Evaporation! The warm ground and sun dry it up.',
];

const response = (
  s: MockStudent,
  answers: Answers,
  i: number,
  classId: string,
  classPeriod: string
): VideoActivityResponse => {
  const given = QUESTIONS.filter((q) => answers[q.id] !== undefined);
  const done = given.length === QUESTIONS.length;
  const joinedAt = NOW - (26 - i) * MIN;
  return {
    _responseKey: s.uid,
    studentUid: s.uid,
    joinedAt,
    answers: given.map((q, n) => ({
      questionId: q.id,
      answer:
        answers[q.id] === RIGHT.wq4
          ? WRITTEN[i % WRITTEN.length]
          : (answers[q.id] ?? ''),
      answeredAt: joinedAt + (n + 1) * 70_000,
    })),
    completedAt: done ? joinedAt + 7 * MIN : null,
    score: null,
    classPeriod,
    classId,
    ...(done ? { completedAttempts: 1 } : {}),
    ...(i === 3 ? { tabSwitchWarnings: 2 } : {}),
  };
};

const responsesFor = (
  students: MockStudent[],
  answers: Answers[],
  cls: { id: string; name: string }
) => students.map((s, i) => response(s, answers[i] ?? {}, i, cls.id, cls.name));

const PERIOD_1_RESPONSES = responsesFor(
  PERIOD_1_STUDENTS,
  PERIOD_1_ANSWERS,
  PERIOD_1
);
const BOTH_RESPONSES = [
  ...PERIOD_1_RESPONSES,
  ...responsesFor(PERIOD_3_STUDENTS, PERIOD_3_ANSWERS, PERIOD_3),
];

const session = (
  over: Partial<VideoActivitySession> = {}
): VideoActivitySession => ({
  id: 'pg-va-session',
  activityId: 'pg-va-water',
  activityTitle: TITLE,
  assignmentName: `${TITLE} (${PERIOD_1.name})`,
  teacherUid: 'mock-user-id',
  youtubeUrl: YOUTUBE_URL,
  questions: QUESTIONS,
  status: 'active',
  allowedPins: [],
  createdAt: NOW - 40 * MIN,
  periodNames: [PERIOD_1.name],
  classId: PERIOD_1.id,
  classIds: [PERIOD_1.id],
  classPeriodByClassId: { [PERIOD_1.id]: PERIOD_1.name },
  settings: {
    autoPlay: false,
    requireCorrectAnswer: true,
    allowSkipping: false,
  },
  ...over,
});

const BOTH_CLASSES: Partial<VideoActivitySession> = {
  assignmentName: TITLE,
  periodNames: [PERIOD_1.name, PERIOD_3.name],
  classIds: [PERIOD_1.id, PERIOD_3.id],
  classPeriodByClassId: {
    [PERIOD_1.id]: PERIOD_1.name,
    [PERIOD_3.id]: PERIOD_3.name,
  },
};

const OPEN_IN_PROGRESS: readonly AutoClickStep[] = [
  { selector: 'button[aria-expanded="false"]', text: 'In progress' },
];

export const VaMonitorScene: React.FC<{ classes?: boolean }> = ({
  classes = false,
}) => {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <VideoActivityLiveMonitor
        session={session(classes ? BOTH_CLASSES : {})}
        responses={classes ? BOTH_RESPONSES : PERIOD_1_RESPONSES}
        onEnd={resolved}
        onPause={resolved}
        onResume={resolved}
        onUnlockStudent={resolved}
        onBack={noop}
        onEditSettings={() => setEditing(true)}
      />
      {editing && (
        <VideoAssignmentSettingsModal
          assignment={ASSIGNMENT}
          rosters={ROSTERS}
          onClose={() => setEditing(false)}
          onSave={() => setEditing(false)}
        />
      )}
      {!classes && <AutoClick steps={OPEN_IN_PROGRESS} />}
    </>
  );
};

// The class watches together; the teacher has stopped on question 1 with the answers showing.
const PRESENT_SESSION = session({
  sessionMode: 'teacher',
  live: {
    currentQuestionId: 'wq1',
    questionPhase: 'open',
    resultsShown: true,
    answerRevealed: false,
    askedQuestionIds: ['wq1'],
    skippedQuestionIds: [],
    playheadSeconds: 42,
    updatedAt: NOW - MIN,
  },
});

export const VaPresentScene: React.FC = () => (
  <VideoActivityLivePlayer
    session={PRESENT_SESSION}
    responses={PERIOD_1_RESPONSES}
    onEnd={resolved}
    onBack={noop}
  />
);

const ENDED = session({ status: 'ended', endedAt: NOW - 5 * MIN });

const OPEN_WRITTEN: readonly AutoClickStep[] = [
  { selector: 'button', text: 'Question results' },
  { selector: 'button[aria-expanded="false"]', text: 'Mark' },
];

export const VaResultsScene: React.FC<{ written?: boolean }> = ({
  written = false,
}) => (
  <>
    <VideoActivityResults
      session={ENDED}
      responses={PERIOD_1_RESPONSES}
      onBack={noop}
    />
    {written && <AutoClick steps={OPEN_WRITTEN} />}
  </>
);

export const VaCreateScene: React.FC = () => (
  <Creator
    onBack={noop}
    onSave={resolved}
    aiEnabled
    audioTranscriptionEnabled
    createTemplateSheet={() => Promise.resolve('')}
  />
);

const roster = (
  cls: { id: string; name: string },
  students: MockStudent[]
): ClassRoster => ({
  id: cls.id,
  name: cls.name,
  driveFileId: null,
  studentCount: students.length,
  createdAt: 0,
  origin: 'classlink',
  students: students.map((s) => ({
    id: s.uid,
    firstName: s.givenName,
    lastName: s.familyName,
    pin: s.uid.slice(-2),
    classLinkSourcedId: `SID-${s.uid}`,
  })),
});

const ROSTERS: ClassRoster[] = [
  roster(PERIOD_1, PERIOD_1_STUDENTS),
  roster(PERIOD_3, PERIOD_3_STUDENTS),
];

const day = (offset: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};

const ASSIGNMENT = {
  id: 'pg-va-session',
  activityId: 'pg-va-water',
  activityTitle: TITLE,
  activityDriveFileId: 'drive-water',
  teacherUid: 'mock-user-id',
  status: 'active',
  createdAt: NOW - 40 * MIN,
  updatedAt: NOW - 40 * MIN,
  rosterIds: ROSTERS.map((r) => r.id),
  openAt: day(0, 8),
  closeAt: day(2, 15),
  dueAt: day(2, 15),
  sessionSettings: {
    autoPlay: false,
    requireCorrectAnswer: true,
    allowSkipping: false,
  },
  sessionOptions: {
    attemptLimit: 2,
    answerRulesSet: true,
    tabWarningsEnabled: true,
    shuffleAnswerOptions: true,
  },
} as VideoActivityAssignment;

export const VaSettingsScene: React.FC = () => (
  <>
    <VaResultsScene />
    <VideoAssignmentSettingsModal
      assignment={ASSIGNMENT}
      rosters={ROSTERS}
      onClose={noop}
      onSave={noop}
    />
  </>
);

const SHARED: SubShareVideoActivityView = {
  id: 'pg-va-water',
  title: TITLE,
  youtubeUrl: YOUTUBE_URL,
  createdAt: NOW - 30 * 24 * 60 * MIN,
  updatedAt: NOW - 2 * 24 * 60 * MIN,
  questions: QUESTIONS,
};

export const VaSharedScene: React.FC = () => (
  <SharedBoardItemPanel
    label="video activity"
    onCopy={() => Promise.resolve('')}
    onCopied={noop}
  >
    <VideoActivityPreview activity={SHARED} />
  </SharedBoardItemPanel>
);
