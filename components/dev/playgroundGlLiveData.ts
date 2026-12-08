// Guided Learning sample data for the Playground's live widget: every library set opens, and three assignments carry class answers.

import type {
  ClassRoster,
  GuidedLearningAssignment,
  GuidedLearningResponse,
  GuidedLearningSet,
  GuidedLearningStep,
} from '@/types';
import { toPublicStep } from '@/utils/guidedLearningPublicStep';
import {
  GL_ASSIGNMENT,
  GL_LIBRARY,
  GL_PROGRESS,
  GL_RESPONSES,
  GL_SESSION_DOC,
  GL_SET,
} from './playgroundGlData';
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

const slide = (bg: string, band: string, label: string, n: number): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<rect width="1600" height="900" fill="${bg}"/>
<circle cx="${640 + n * 120}" cy="440" r="${200 - n * 25}" fill="${band}" opacity="0.85"/>
<rect x="0" y="720" width="1600" height="180" fill="${band}"/>
<text x="64" y="112" font-family="Arial, sans-serif" font-size="64" font-weight="700" fill="#0f172a">${label}</text>
</svg>`
  )}`;

interface Topic {
  colors: [string, string];
  /** Slide captions; steps cycle through them. */
  slides: string[];
  notes: [string, string][];
  questions: [string, string, string[]][];
}

// Content for the library's other sets, by title (playgroundGlData.ts LIBRARY_TITLES).
const TOPICS: Record<string, Topic> = {
  'Layers of the Earth': {
    colors: ['#fef3c7', '#b45309'],
    slides: ['The crust', 'The mantle', 'The core'],
    notes: [
      [
        'The crust',
        'The thin rocky layer we live on. It is thickest under the continents.',
      ],
      [
        'The mantle',
        'Hot rock that moves very slowly. It is the thickest layer.',
      ],
      [
        'The outer core',
        'Liquid iron and nickel. Its motion makes Earth’s magnetic field.',
      ],
      [
        'The inner core',
        'Solid metal at the center, as hot as the surface of the sun.',
      ],
    ],
    questions: [
      [
        'Which layer do we live on?',
        'The crust',
        ['The mantle', 'The outer core', 'The inner core'],
      ],
      [
        'Which layer is liquid metal?',
        'The outer core',
        ['The crust', 'The mantle', 'The inner core'],
      ],
    ],
  },
  'Parts of a plant cell': {
    colors: ['#dcfce7', '#15803d'],
    slides: ['The cell wall', 'Chloroplasts', 'The vacuole', 'The nucleus'],
    notes: [
      [
        'Cell wall',
        'A stiff layer outside the membrane that gives the cell its shape.',
      ],
      ['Cell membrane', 'Controls what enters and leaves the cell.'],
      ['Chloroplast', 'Uses sunlight to make food for the plant.'],
      ['Vacuole', 'A large sac that stores water and keeps the cell firm.'],
      ['Nucleus', 'Holds the cell’s DNA and directs its work.'],
    ],
    questions: [
      [
        'Which part makes food from sunlight?',
        'Chloroplast',
        ['Vacuole', 'Nucleus', 'Cell wall'],
      ],
      [
        'Which part holds the DNA?',
        'Nucleus',
        ['Chloroplast', 'Cell membrane', 'Vacuole'],
      ],
      [
        'What keeps a plant cell firm?',
        'The vacuole',
        ['The nucleus', 'The membrane', 'Chloroplasts'],
      ],
    ],
  },
  'Reading a weather map': {
    colors: ['#e0f2fe', '#0369a1'],
    slides: ['Highs and lows', 'Fronts', 'Temperature'],
    notes: [
      [
        'High pressure',
        'An H marks high pressure. It usually brings clear, calm weather.',
      ],
      [
        'Low pressure',
        'An L marks low pressure. It often brings clouds and rain.',
      ],
      [
        'Cold front',
        'A blue line with triangles. Cold air pushes in and storms can form.',
      ],
      [
        'Warm front',
        'A red line with half circles. Warm air slides in over cold air.',
      ],
      ['Isotherms', 'Lines that join places with the same temperature.'],
    ],
    questions: [
      [
        'What does an L on the map show?',
        'Low pressure',
        ['High pressure', 'A lake', 'Light wind'],
      ],
      [
        'A blue line with triangles is a',
        'Cold front',
        ['Warm front', 'Stationary front', 'River'],
      ],
      [
        'What weather does high pressure usually bring?',
        'Clear and calm',
        ['Heavy rain', 'Snow', 'Tornadoes'],
      ],
    ],
  },
  'How a volcano erupts': {
    colors: ['#fee2e2', '#b91c1c'],
    slides: ['Magma chamber', 'The vent', 'Lava and ash', 'After the eruption'],
    notes: [
      [
        'Magma chamber',
        'Melted rock collects in a pool deep under the volcano.',
      ],
      ['Pressure builds', 'Gas in the magma pushes up, like a shaken soda.'],
      ['The vent', 'The opening where magma escapes to the surface.'],
      ['Lava', 'Magma is called lava once it reaches the surface.'],
      ['Ash cloud', 'Explosive eruptions throw ash high into the air.'],
      ['New land', 'Cooled lava hardens into new rock.'],
    ],
    questions: [
      [
        'What is magma called once it reaches the surface?',
        'Lava',
        ['Ash', 'Crust', 'Mantle'],
      ],
      ['What pushes magma up?', 'Gas pressure', ['Wind', 'Rain', 'The moon']],
      [
        'Where does magma collect under a volcano?',
        'The magma chamber',
        ['The vent', 'The crater lake', 'The ash cloud'],
      ],
    ],
  },
  'The rock cycle': {
    colors: ['#ede9fe', '#6d28d9'],
    slides: [
      'Igneous rock',
      'Sedimentary rock',
      'Metamorphic rock',
      'Weathering',
    ],
    notes: [
      ['Igneous rock', 'Forms when magma or lava cools and hardens.'],
      ['Weathering', 'Wind and water break rock into small pieces.'],
      [
        'Sediment',
        'Small pieces settle in layers at the bottom of lakes and seas.',
      ],
      ['Sedimentary rock', 'Layers press together and cement into rock.'],
      ['Metamorphic rock', 'Heat and pressure change rock without melting it.'],
      ['Melting', 'Rock deep underground can melt back into magma.'],
    ],
    questions: [
      [
        'Which rock forms from cooled lava?',
        'Igneous',
        ['Sedimentary', 'Metamorphic', 'Fossil'],
      ],
      [
        'What turns rock into sediment?',
        'Weathering',
        ['Melting', 'Cooling', 'Pressure'],
      ],
      [
        'Heat and pressure make which rock?',
        'Metamorphic',
        ['Igneous', 'Sedimentary', 'Sandstone'],
      ],
      [
        'Sandstone is which kind of rock?',
        'Sedimentary',
        ['Igneous', 'Metamorphic', 'Volcanic'],
      ],
    ],
  },
};

const isQuestion = (s: GuidedLearningStep): boolean =>
  s.interactionType === 'question';

/** A full set with exactly `count` steps: notes, with a question after every two. */
const topicSet = (
  id: string,
  title: string,
  count: number,
  createdAt: number,
  updatedAt: number
): GuidedLearningSet => {
  const t = TOPICS[title];
  const imageUrls = t.slides.map((label, n) =>
    slide(t.colors[0], t.colors[1], label, n)
  );
  const steps: GuidedLearningStep[] = [];
  let note = 0;
  let q = 0;
  while (steps.length < count) {
    const n = steps.length;
    const imageIndex = Math.min(
      imageUrls.length - 1,
      Math.floor((n / count) * imageUrls.length)
    );
    if (n % 3 === 2 && q < t.questions.length) {
      const [text, right, wrong] = t.questions[q++];
      steps.push({
        id: `${id}-q${q}`,
        xPct: 50,
        yPct: 50,
        imageIndex,
        interactionType: 'question',
        question: {
          type: 'multiple-choice',
          text,
          choices: [right, ...wrong],
          correctAnswer: right,
        },
      });
    } else {
      const [label, text] = t.notes[note++ % t.notes.length];
      steps.push({
        id: `${id}-s${n + 1}`,
        xPct: 20 + ((n * 23) % 60),
        yPct: 30 + ((n * 17) % 40),
        imageIndex,
        label,
        text,
        interactionType: n % 4 === 1 ? 'spotlight' : 'tooltip',
        ...(n % 4 === 1
          ? { spotlightRadius: 14 }
          : { region: { shape: 'ellipse' as const, wPct: 18, hPct: 20 } }),
      });
    }
  }
  return {
    id,
    schemaVersion: 3,
    title,
    description: `A short tour of ${title.toLowerCase()}.`,
    imageUrls,
    steps,
    mode: 'structured',
    createdAt,
    updatedAt,
  };
};

const SETS: GuidedLearningSet[] = GL_LIBRARY.map((m) =>
  m.id === GL_SET.id
    ? GL_SET
    : topicSet(m.id, m.title, m.stepCount, m.createdAt, m.updatedAt)
);

const setById = (id: string): GuidedLearningSet => {
  const set = SETS.find((s) => s.id === id);
  if (!set) throw new Error(`No sample set ${id}`);
  return set;
};

interface SampleClass {
  id: string;
  name: string;
  students: MockStudent[];
}

const P1: SampleClass = { ...PERIOD_1, students: PERIOD_1_STUDENTS };
const P3: SampleClass = { ...PERIOD_3, students: PERIOD_3_STUDENTS };

/** The session doc and every student's answers and progress, for one assignment. */
const sessionDocs = (
  set: GuidedLearningSet,
  sessionId: string,
  cls: SampleClass,
  startedAt: number,
  /** How far along the class is, 0 to 1. */
  along: number
): Docs => {
  const questions = set.steps.filter(isQuestion);
  const docs: Docs = {
    [`guided_learning_sessions/${sessionId}`]: {
      id: sessionId,
      title: set.title,
      mode: set.mode,
      imageUrls: set.imageUrls,
      publicSteps: set.steps.map(toPublicStep),
      teacherUid: HARNESS_UID,
      createdAt: startedAt,
      classId: cls.id,
      classIds: [cls.id],
      periodNames: [cls.name],
      scoreVisibility: 'none',
      playerV2: true,
    },
  };
  cls.students.forEach((s, i) => {
    // The last two students never opened it.
    if (i >= cls.students.length - 2) return;
    // Spread the class out around how far along it is.
    const reached = Math.round(
      questions.length * Math.min(1, Math.max(0, along + ((i % 4) - 1) * 0.35))
    );
    const done = reached === questions.length;
    const started = startedAt + (i + 2) * MIN;
    const answers = questions.slice(0, reached).map((step, n) => {
      const right = (i * 5 + n * 3) % 7 > 1;
      const q = step.question;
      const answer = right
        ? (q?.correctAnswer ?? '')
        : (q?.choices?.find((c) => c !== q.correctAnswer) ?? '');
      return { stepId: step.id, answer, isCorrect: right };
    });
    const response: GuidedLearningResponse = {
      sessionId,
      studentAnonymousId: s.uid,
      answers,
      completedAt: done ? started + 12 * MIN : null,
      startedAt: started,
      score: done
        ? Math.round(
            (answers.filter((a) => a.isCorrect).length / questions.length) * 100
          )
        : null,
      classPeriod: cls.name,
      classId: cls.id,
    };
    docs[`guided_learning_sessions/${sessionId}/responses/${s.uid}`] = {
      ...response,
    };
    const lastQuestion = reached ? questions[reached - 1] : null;
    const furthest = done
      ? set.steps.length - 1
      : Math.max(1, lastQuestion ? set.steps.indexOf(lastQuestion) + 1 : 1);
    docs[`guided_learning_sessions/${sessionId}/progress/${s.uid}`] = {
      furthestStepIdx: furthest,
      completed: done,
      steps: Object.fromEntries(
        set.steps.slice(0, furthest + 1).map((step, n) => [
          step.id,
          {
            ms: 4000 + ((i * 977 + n * 1311) % 14000),
            misclicks: (i + n) % 5 === 0 ? 1 : 0,
            hinted: (i + n) % 6 === 0,
          },
        ])
      ),
    };
  });
  return docs;
};

const assignment = (
  set: GuidedLearningSet,
  id: string,
  cls: SampleClass,
  createdAt: number,
  archivedAt?: number
): GuidedLearningAssignment => ({
  id,
  setId: set.id,
  setTitle: set.title,
  sessionId: id,
  teacherUid: HARNESS_UID,
  status: archivedAt ? 'archived' : 'active',
  createdAt,
  updatedAt: archivedAt ?? createdAt,
  ...(archivedAt ? { archivedAt } : {}),
  source: 'personal',
  rosterIds: [cls.id],
});

const LAYERS = setById('pg-gl-0');
const PLANT = setById('pg-gl-1');
const LAYERS_ID = 'pg-gl-session-layers';
const PLANT_ID = 'pg-gl-session-plant';

const roster = (cls: SampleClass): ClassRoster => ({
  id: cls.id,
  name: cls.name,
  driveFileId: null,
  studentCount: cls.students.length,
  createdAt: NOW - 90 * DAY,
  students: cls.students.map((s, i) => ({
    id: s.uid,
    firstName: s.givenName,
    lastName: s.familyName,
    pin: String(2001 + i),
  })),
});

export const glLiveData = (): LiveData => {
  const assignments = [
    assignment(LAYERS, LAYERS_ID, P3, NOW - 2 * DAY),
    assignment(PLANT, PLANT_ID, P1, NOW - 9 * DAY, NOW - 4 * DAY),
  ];
  const firestoreDocs: Docs = {
    // Each set's card shows its own first slide.
    ...Object.fromEntries(
      GL_LIBRARY.map((m) => [
        userPath(`guided_learning/${m.id}`),
        { ...m, imageUrl: setById(m.id).imageUrls[0] },
      ])
    ),
    [userPath(`guided_learning_assignments/${GL_ASSIGNMENT.id}`)]: {
      ...GL_ASSIGNMENT,
    },
    [`guided_learning_sessions/${GL_ASSIGNMENT.id}`]: { ...GL_SESSION_DOC },
    ...Object.fromEntries(
      GL_RESPONSES.map((r) => [
        `guided_learning_sessions/${GL_ASSIGNMENT.id}/responses/${r.studentAnonymousId}`,
        { ...r },
      ])
    ),
    ...Object.fromEntries(
      Object.entries(GL_PROGRESS).map(([uid, progress]) => [
        `guided_learning_sessions/${GL_ASSIGNMENT.id}/progress/${uid}`,
        { ...progress },
      ])
    ),
    ...Object.fromEntries(
      assignments.map((a) => [
        userPath(`guided_learning_assignments/${a.id}`),
        { ...a },
      ])
    ),
    ...sessionDocs(LAYERS, LAYERS_ID, P3, NOW - 2 * DAY, 0.6),
    ...sessionDocs(PLANT, PLANT_ID, P1, NOW - 9 * DAY, 1),
  };
  const driveFiles = Object.fromEntries(
    GL_LIBRARY.map((m) => [m.driveFileId, setById(m.id)])
  );
  return {
    firestoreDocs,
    driveFiles,
    rosters: [roster(P1), roster(P3)],
    bypassDrivePrefix: 'mock_gl_drive',
  };
};
