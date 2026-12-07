// Video Activity sample data under a Playground working widget: library, Drive files, assignments, sessions and a class's answers.

import type {
  ClassRoster,
  VideoActivityAssignment,
  VideoActivityData,
  VideoActivityMetadata,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import { buildVideoActivitySessionDoc } from '@/utils/videoActivitySessionDoc';
import {
  VA_KEY_DOC_ID,
  VA_KEY_SUBCOLLECTION,
} from '@/utils/videoActivityPublicQuestions';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
} from '@/utils/quizSessionContent';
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
const DAY = 24 * 60 * MIN;
const YOUTUBE = 'https://www.youtube.com/watch?v=al-do-HGuIk';

/** [question, right answer, wrong answers, seconds into the video]; MA joins right answers with |, no wrong answers on SA. */
type Item = [string, string, string[], number];

interface SampleActivity {
  title: string;
  items: Item[];
  /** Type per item, in order; MC unless listed. */
  types?: Partial<Record<number, VideoActivityQuestion['type']>>;
  /** Sample written answers, cycled through the class. */
  written?: string[];
}

// The Typical fixture's library, in its order (fixtures/assignmentLibraries.ts); the first three are assigned.
const ACTIVITIES: SampleActivity[] = [
  {
    title: 'The Water Cycle',
    items: [
      [
        'What makes liquid water turn into water vapor?',
        'Heat from the sun',
        ['Wind', 'Gravity', 'Moonlight'],
        42,
      ],
      [
        'Water vapor cools and forms clouds through ____.',
        'condensation',
        [],
        95,
      ],
      [
        'Which of these are kinds of precipitation?',
        'Rain|Snow|Hail',
        ['Fog', 'Dew'],
        150,
      ],
      ['Explain why a puddle disappears on a sunny day.', '', [], 205],
      [
        'Where does most evaporation on Earth happen?',
        'Oceans',
        ['Lakes', 'Rivers', 'Glaciers'],
        260,
      ],
    ],
    types: { 1: 'FIB', 2: 'MA', 3: 'SA' },
    written: [
      'The sun heats the water and it evaporates into the air as water vapor.',
      'The heat turns it into vapor and it goes up into the sky.',
      'It evaporates. The sun gives the water energy so it rises as a gas.',
      'Sunlight warms the puddle until the water turns into vapor.',
      'The water goes into the air because of the heat.',
      'It soaks into the ground.',
    ],
  },
  {
    title: 'How Cells Divide',
    items: [
      [
        'What does a cell copy before it divides?',
        'Its DNA',
        ['Its membrane', 'Its vacuole', 'Its cell wall'],
        35,
      ],
      [
        'In which phase do chromosomes line up in the middle?',
        'Metaphase',
        ['Prophase', 'Anaphase', 'Telophase'],
        88,
      ],
      [
        'Cell division that makes body cells is called ____.',
        'mitosis',
        [],
        140,
      ],
      [
        'How many cells does one round of mitosis make?',
        'Two',
        ['One', 'Four', 'Eight'],
        190,
      ],
    ],
    types: { 2: 'FIB' },
  },
  {
    title: 'Newton’s Laws in Sports',
    items: [
      [
        'A soccer ball keeps rolling until friction stops it. Which law is this?',
        'The first law',
        ['The second law', 'The third law', 'The law of gravity'],
        30,
      ],
      [
        'Why does a bowling ball need a harder push than a soccer ball?',
        'It has more mass',
        ['It is rounder', 'It is slower', 'It has less inertia'],
        84,
      ],
      [
        'Which of these show the third law?',
        'A swimmer pushing off the wall|A rocket launching',
        ['A ball sitting still', 'A runner slowing down'],
        131,
      ],
      [
        'Describe how a sprinter uses the starting blocks to push off.',
        '',
        [],
        178,
      ],
      ['Force equals mass times ____.', 'acceleration', [], 226],
      [
        'A hockey puck glides far on ice because ice has little',
        'Friction',
        ['Mass', 'Gravity', 'Speed'],
        270,
      ],
    ],
    types: { 2: 'MA', 3: 'SA', 4: 'FIB' },
    written: [
      'The sprinter pushes back on the blocks and the blocks push them forward.',
      'They push hard against the blocks so they get a fast start.',
      'Third law. Action is the foot pushing back, reaction is the block pushing forward.',
      'The blocks keep their feet from slipping.',
      'They lean forward and push with both legs at once.',
      'Pushing back on the block gives them a force forward, so they speed up fast.',
      'The block pushes them the same amount they push it.',
      'They put their feet on the blocks and run.',
      'Equal and opposite forces. The harder they push back, the faster they go.',
      'The blocks help them start at the same time as everyone.',
    ],
  },
  {
    title: 'Types of Volcanoes',
    items: [
      [
        'Which volcano has gentle slopes and runny lava?',
        'Shield volcano',
        ['Cinder cone', 'Composite volcano', 'Caldera'],
        50,
      ],
      [
        'Mount Fuji is which kind of volcano?',
        'Composite volcano',
        ['Shield volcano', 'Cinder cone', 'Fissure'],
        120,
      ],
      ['Melted rock under the ground is called ____.', 'magma', [], 180],
      [
        'Which volcano is the smallest?',
        'Cinder cone',
        ['Shield volcano', 'Composite volcano', 'Supervolcano'],
        240,
      ],
    ],
    types: { 2: 'FIB' },
  },
  {
    title: 'The Rock Cycle',
    items: [
      [
        'Which rock forms from cooled lava?',
        'Igneous',
        ['Sedimentary', 'Metamorphic', 'Fossil'],
        40,
      ],
      [
        'Which rock forms in layers?',
        'Sedimentary',
        ['Igneous', 'Metamorphic', 'Granite'],
        100,
      ],
      ['Heat and pressure make ____ rock.', 'metamorphic', [], 160],
    ],
    types: { 2: 'FIB' },
  },
  {
    title: 'Weather vs. Climate',
    items: [
      [
        'Which one describes climate?',
        'Average conditions over 30 years',
        ['Rain this afternoon', 'Today’s high', 'A storm next week'],
        45,
      ],
      [
        'What tool measures air pressure?',
        'Barometer',
        ['Thermometer', 'Anemometer', 'Rain gauge'],
        110,
      ],
      ['Explain the difference between weather and climate.', '', [], 175],
    ],
    types: { 2: 'SA' },
    written: [
      'Weather is what happens today. Climate is the pattern over many years.',
    ],
  },
];

const questionsOf = (a: SampleActivity, i: number): VideoActivityQuestion[] =>
  a.items.map(([text, correctAnswer, incorrectAnswers, timestamp], n) => {
    const type = a.types?.[n] ?? 'MC';
    return {
      id: `va${i}-q${n + 1}`,
      type,
      text,
      timestamp,
      timeLimit: 0,
      correctAnswer,
      incorrectAnswers,
      points: type === 'MA' || type === 'SA' ? 2 : 1,
      ...(type === 'MA' ? { allowPartialCredit: true } : {}),
    };
  });

const activityData = (a: SampleActivity, i: number): VideoActivityData => ({
  id: `fx-va-${i}`,
  title: a.title,
  youtubeUrl: YOUTUBE,
  videoDuration: 312,
  questions: questionsOf(a, i),
  createdAt: NOW - (i + 30) * DAY,
  updatedAt: NOW - (i + 2) * DAY,
});

type Progress = 'done' | 'working' | 'joined';

// A student who gets each question right or not, so scores spread out.
const isRight = (student: number, question: number): boolean =>
  (student * 7 + question * 3) % 10 < 7 - (student % 3);

const wrongAnswer = (q: VideoActivityQuestion, s: number): string => {
  if (q.type === 'MA') {
    const right = q.correctAnswer.split('|');
    return s % 2 ? right[0] : [...right, q.incorrectAnswers[0]].join('|');
  }
  if (q.type === 'FIB') return ['not sure', 'evaporation', 'meiosis'][s % 3];
  return q.incorrectAnswers[s % Math.max(1, q.incorrectAnswers.length)] ?? '';
};

const responsesFor = (
  a: SampleActivity,
  questions: VideoActivityQuestion[],
  students: MockStudent[],
  cls: { id: string; name: string },
  progress: (s: number) => Progress,
  graded: boolean
): VideoActivityResponse[] =>
  students.map((student, s) => {
    const state = progress(s);
    const joinedAt = NOW - (30 - s) * MIN;
    const answered =
      state === 'done'
        ? questions
        : state === 'joined'
          ? []
          : questions.slice(0, 1 + (s % 3));
    const grading: VideoActivityResponse['grading'] = {};
    const answers = answered.map((q, n) => {
      if (q.type === 'SA' && graded && s % 3 === 0)
        grading[q.id] = {
          pointsAwarded: s % 2 ? 1 : 2,
          gradedBy: 'teacher',
          gradedAt: NOW - 5 * MIN,
        };
      return {
        questionId: q.id,
        answer:
          q.type === 'SA'
            ? (a.written ?? [''])[s % (a.written?.length ?? 1)]
            : isRight(s, n)
              ? q.correctAnswer
              : wrongAnswer(q, s),
        answeredAt: joinedAt + (n + 1) * 70_000,
      };
    });
    return {
      studentUid: student.uid,
      // The name lookup answers on the signed-in Playground; the auth-bypass harness has no user, so it shows this.
      name: `${student.givenName} ${student.familyName}`,
      joinedAt,
      answers,
      completedAt: state === 'done' ? joinedAt + 8 * MIN : null,
      score: null,
      classPeriod: cls.name,
      classId: cls.id,
      ...(state === 'done' ? { completedAttempts: 1 } : {}),
      ...(s === 3 ? { tabSwitchWarnings: 2 } : {}),
      ...(Object.keys(grading).length ? { grading } : {}),
    };
  });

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

type Run = 'self-paced' | 'live' | 'ended';

interface SampleAssignment {
  activity: number;
  run: Run;
  classes: { id: string; name: string }[];
}

// Self-paced in two classes with students still working; a live run stopped on a question; an ended one with written answers to mark.
const ASSIGNED: SampleAssignment[] = [
  { activity: 0, run: 'self-paced', classes: [PERIOD_1, PERIOD_3] },
  { activity: 1, run: 'live', classes: [PERIOD_1] },
  { activity: 2, run: 'ended', classes: [PERIOD_3] },
];

const STUDENTS: Record<string, MockStudent[]> = {
  [PERIOD_1.id]: PERIOD_1_STUDENTS,
  [PERIOD_3.id]: PERIOD_3_STUDENTS,
};

const progressFor =
  (run: Run): ((s: number) => Progress) =>
  (s) => {
    if (run === 'ended') return 'done';
    if (run === 'live') return s < 11 ? 'working' : 'joined';
    return s < 7 ? 'done' : s < 11 ? 'working' : 'joined';
  };

const sessionDocs = (
  sample: SampleAssignment,
  id: string,
  data: VideoActivityData
): Docs => {
  const settings = {
    autoPlay: false,
    requireCorrectAnswer: true,
    allowSkipping: false,
  };
  const built = buildVideoActivitySessionDoc({
    sessionId: id,
    activity: data,
    teacherUid: HARNESS_UID,
    assignmentName: data.title,
    settings,
    sessionOptions: { attemptLimit: 2, tabWarningsEnabled: true },
    status: sample.run === 'ended' ? 'ended' : 'active',
    now: NOW - 45 * MIN,
    gates: {
      tabAwayTimerOn: false,
      pageProtectionsOn: false,
      allowAnonymousJoin: false,
    },
    sessionMode: sample.run === 'live' ? 'teacher' : 'student',
    classIds: sample.classes.map((c) => c.id),
    periodNames: sample.classes.map((c) => c.name),
    rosterIds: sample.classes.map((c) => c.id),
    classPeriodByClassId: Object.fromEntries(
      sample.classes.map((c) => [c.id, c.name])
    ),
    window: { dueAt: NOW + 2 * DAY },
  });
  const first = data.questions[0];
  const session: VideoActivitySession =
    sample.run === 'live'
      ? {
          ...built.session,
          status: 'active',
          live: {
            currentQuestionId: first.id,
            questionPhase: 'open',
            resultsShown: true,
            answerRevealed: false,
            askedQuestionIds: [first.id],
            skippedQuestionIds: [],
            playheadSeconds: first.timestamp,
            updatedAt: NOW - MIN,
          },
        }
      : sample.run === 'ended'
        ? { ...built.session, endedAt: NOW - 2 * DAY }
        : built.session;
  const out: Docs = {
    [`video_activity_sessions/${id}`]: { ...session },
    [`video_activity_sessions/${id}/${VA_KEY_SUBCOLLECTION}/${VA_KEY_DOC_ID}`]:
      { ...built.key },
  };
  if (built.content)
    out[
      `video_activity_sessions/${id}/${QUIZ_CONTENT_COLLECTION}/${QUIZ_CONTENT_DOC}`
    ] = { ...built.content };
  return out;
};

/** The Video Activity library, its Drive files and three assignments with a class at work in each. */
export const videoLiveData = (): LiveData => {
  const firestoreDocs: Docs = {};
  const driveFiles: Record<string, unknown> = {};
  const datas = ACTIVITIES.map(activityData);
  datas.forEach((data, i) => {
    const driveFileId = `drive-fx-va-${i}`;
    driveFiles[driveFileId] = data;
    const meta: VideoActivityMetadata = {
      id: data.id,
      title: data.title,
      youtubeUrl: data.youtubeUrl,
      driveFileId,
      questionCount: data.questions.length,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
    firestoreDocs[userPath(`video_activities/${data.id}`)] = { ...meta };
  });
  ASSIGNED.forEach((sample, i) => {
    const data = datas[sample.activity];
    const id = `fx-vaa-${i}`;
    const assignment: VideoActivityAssignment = {
      id,
      activityId: data.id,
      activityTitle: data.title,
      activityDriveFileId: `drive-fx-va-${sample.activity}`,
      teacherUid: HARNESS_UID,
      status: sample.run === 'ended' ? 'inactive' : 'active',
      ...(sample.run === 'live' ? { sessionMode: 'teacher' as const } : {}),
      periodNames: sample.classes.map((c) => c.name),
      rosterIds: sample.classes.map((c) => c.id),
      sessionSettings: {
        autoPlay: false,
        requireCorrectAnswer: true,
        allowSkipping: false,
      },
      sessionOptions: { attemptLimit: 2, tabWarningsEnabled: true },
      dueAt: NOW + 2 * DAY,
      mode: 'submissions',
      createdAt: NOW - (i + 1) * DAY,
      updatedAt: NOW - (i + 1) * 3_600_000,
    };
    firestoreDocs[userPath(`video_activity_assignments/${id}`)] = {
      ...assignment,
    };
    Object.assign(firestoreDocs, sessionDocs(sample, id, data));
    for (const cls of sample.classes)
      for (const r of responsesFor(
        ACTIVITIES[sample.activity],
        data.questions,
        STUDENTS[cls.id],
        cls,
        progressFor(sample.run),
        sample.run === 'ended'
      ))
        firestoreDocs[
          `video_activity_sessions/${id}/responses/${r.studentUid}`
        ] = { ...r };
  });
  return {
    firestoreDocs,
    driveFiles,
    rosters: [
      roster(PERIOD_1, PERIOD_1_STUDENTS),
      roster(PERIOD_3, PERIOD_3_STUDENTS),
    ],
  };
};
