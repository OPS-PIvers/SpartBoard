import type {
  GuidedLearningSet,
  GuidedLearningStep,
  Student,
  WidgetType,
} from '@/types';
import {
  DEFAULT_HELP_CATEGORIES,
  type HelpCategory,
  type HelpResourceItem,
} from '@/types/helpCenter';
import { requestStartTour } from './tourState';

type TourSetup = NonNullable<GuidedLearningSet['tourSetup']>;

export interface TestStepResult {
  index: number;
  stepId: string;
  anchor: string;
  status: 'found' | 'missing' | 'plain';
  handedBack?: boolean;
  noOption?: boolean;
  picture?: string;
  w?: number;
  h?: number;
}

export interface TestRunState {
  setId: string;
  steps: number;
  results: TestStepResult[];
  done: boolean;
  finished: boolean;
}

export interface ConnectorTourView {
  set_id: string;
  title?: string;
  steps: (Partial<GuidedLearningStep> & { id: string })[];
  tour_widgets?: string[];
  layouts?: TourSetup['layouts'];
  materials?: TourSetup['materials'];
  use_teacher_board?: boolean;
  autopilot?: boolean;
}

const SAMPLE_NAMES = [
  'Ada Park',
  'Ben Ortiz',
  'Cleo Grant',
  'Dev Shah',
  'Eli Moore',
  'Fay Kim',
  'Gus Reed',
  'Hana Cole',
  'Ian Ruiz',
  'Jo Lane',
  'Kai Ward',
  'Lu Chen',
];

export const SAMPLE_CLASS_NAME = 'Sample class';

export const sampleStudents = (): Student[] =>
  SAMPLE_NAMES.map((name, i) => {
    const [firstName, lastName] = name.split(' ');
    return { id: `sample-${i + 1}`, firstName, lastName, pin: '' };
  });

let pending: GuidedLearningSet | null = null;
let run: TestRunState | null = null;

export function setFromConnectorView(
  view: ConnectorTourView
): GuidedLearningSet {
  const now = Date.now();
  return {
    id: view.set_id,
    title: view.title ?? 'Live tour',
    imageUrls: [],
    steps: view.steps.map((s): GuidedLearningStep => ({
      xPct: 50,
      yPct: 50,
      imageIndex: 0,
      interactionType: 'tooltip',
      ...s,
    })),
    mode: 'tour',
    tourSetup: {
      widgets: (view.tour_widgets ?? []) as WidgetType[],
      ...(view.layouts?.length ? { layouts: view.layouts } : {}),
      ...(view.materials?.length ? { materials: view.materials } : {}),
      ...(view.use_teacher_board ? { useTeacherBoard: true as const } : {}),
      autopilot: true,
    },
    createdAt: now,
    updatedAt: now,
  };
}

export const TEST_RUN_PROJECT = 'dummy';

export const isTestRunProject = (): boolean =>
  import.meta.env.DEV &&
  String(import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '') === TEST_RUN_PROJECT;

const SAMPLE_HELP_GUIDES: [string, string, string, WidgetType[]][] = [
  ['getting-started', 'Your first board', 'Add widgets and arrange them.', []],
  ['getting-started', 'Using the Dock', 'Find and launch every tool.', []],
  [
    'boards-widgets',
    'Set up the Timer',
    'Count down for any activity.',
    ['time-tool'],
  ],
  [
    'boards-widgets',
    'Plan your day with Schedule',
    'Show the day at a glance.',
    ['schedule'],
  ],
  [
    'quizzes-activities',
    'Make a quiz',
    'Write questions and an answer key.',
    ['quiz'],
  ],
  [
    'quizzes-activities',
    'Assign a quiz to a class',
    'Share a join code and watch results.',
    ['quiz'],
  ],
  [
    'quizzes-activities',
    'Build a video activity',
    'Add questions to a YouTube video.',
    ['video-activity'],
  ],
  ['sharing-classes', 'Add a class', 'Type or paste a roster.', ['classes']],
  ['sharing-classes', 'Share a board', 'Send a copy to a colleague.', []],
];

export const sampleHelpCategories = (): HelpCategory[] =>
  DEFAULT_HELP_CATEGORIES.filter((c) => c.id !== 'admin');

export const sampleHelpItems = (): HelpResourceItem[] =>
  SAMPLE_HELP_GUIDES.map(
    ([categoryId, title, description, widgetTypes], i) => ({
      id: `sample-help-${i + 1}`,
      kind: 'guided-learning',
      title,
      description,
      categoryId,
      order: i,
      visible: true,
      orgId: null,
      widgetTypes,
      url: null,
      embedType: null,
      setId: `sample-help-set-${i + 1}`,
      openCount: 0,
      createdBy: 'sample',
      createdByEmail: '',
      createdAt: 0,
      updatedAt: 0,
    })
  );

let pendingPlay: GuidedLearningSet | null = null;

export function takePlayTour(setId: string): GuidedLearningSet | null {
  if (!pendingPlay || pendingPlay.id !== setId) return null;
  const set = pendingPlay;
  pendingPlay = null;
  return set;
}

export function takeTestTour(setId: string): GuidedLearningSet | null {
  if (!pending || pending.id !== setId) return null;
  const set = pending;
  pending = null;
  return set;
}

export function reportTestStep(
  result: Partial<TestStepResult> & Pick<TestStepResult, 'index'>
): void {
  if (!run || run.done) return;
  const prior = run.results[result.index];
  const keep =
    prior?.status === 'found' &&
    result.status === 'missing' &&
    !result.noOption;
  run.results[result.index] = {
    ...prior,
    ...result,
    ...(keep ? { status: 'found' as const } : {}),
  };
}

export const testStepFound = (index: number): boolean =>
  run?.results[index]?.status === 'found';

export function endTestRun(finished: boolean): void {
  if (!run || run.done) return;
  run.done = true;
  run.finished = finished;
}

export function startTestTour(view: ConnectorTourView): void {
  const set = setFromConnectorView(view);
  pending = set;
  run = {
    setId: set.id,
    steps: set.steps.length,
    results: [],
    done: false,
    finished: false,
  };
  requestStartTour({ setId: set.id, draft: true });
}

declare global {
  interface Window {
    __liveTourRun?: {
      start: (view: ConnectorTourView) => void;
      play: (view: ConnectorTourView) => void;
      state: () => TestRunState | null;
      project: string;
    };
  }
}

export function installTestRunHook(): void {
  if (!import.meta.env.DEV || window.__liveTourRun) return;
  const project = () => String(import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '');
  window.__liveTourRun = {
    start: (view) => {
      if (project() !== TEST_RUN_PROJECT)
        throw new Error(
          `Live tour browser runs need the ${TEST_RUN_PROJECT} Firebase project (vite-verify).`
        );
      startTestTour(view);
    },
    play: (view) => {
      if (project() !== TEST_RUN_PROJECT)
        throw new Error(
          `Live tour browser runs need the ${TEST_RUN_PROJECT} Firebase project (vite-verify).`
        );
      const set = setFromConnectorView(view);
      const setup = set.tourSetup && { ...set.tourSetup };
      if (setup) delete setup.autopilot;
      pendingPlay = setup ? { ...set, tourSetup: setup } : set;
      requestStartTour({ setId: set.id, draft: true });
    },
    state: () => run,
    get project() {
      return project();
    },
  };
}
