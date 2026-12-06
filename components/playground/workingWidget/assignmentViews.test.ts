import { describe, expect, it } from 'vitest';
import type {
  AssignmentKind,
  FlashcardsConfig,
  GuidedLearningConfig,
  QuizConfig,
  VideoActivityView,
  WidgetType,
  WritingConfig,
} from '@/types';
import { WIDGET_FIXTURES } from '@/components/dev/widgetGrader/fixtures';
import { WIDGET_VIEWS } from './widgetViews';

// Paul (Dec 6): every assignment library widget offers every view in the Playground, on sample data.

/** The widget each assignment kind lives in; a new kind fails to compile until it is added. */
const KIND_WIDGETS = {
  quiz: 'quiz',
  'video-activity': 'video-activity',
  'guided-learning': 'guided-learning',
  'mini-app': 'miniApp',
  flashcards: 'flashcards',
  writing: 'writing',
} as const satisfies Record<AssignmentKind, WidgetType>;

/** Library widgets whose teachers assign or run work with a class, beyond the AssignmentKind list. */
const OTHER_LIBRARY_WIDGETS = ['activity-wall'] as const;

const ASSIGNMENT_WIDGETS: WidgetType[] = [
  ...Object.values(KIND_WIDGETS),
  ...OTHER_LIBRARY_WIDGETS,
];

/** What every assignment widget has: its library, the open work, writing it, assigning it, watching, results and the student's screen. */
const CORE_VIEWS = [
  'library',
  'assigned',
  'editor',
  'assign',
  'monitor',
  'results',
  'student',
] as const;

// Each widget's own screens, as its config names them, and the Playground view that shows each one.
const QUIZ_SCREENS = {
  manager: 'library',
  import: 'import',
  editor: 'editor',
  preview: 'preview',
  results: 'results',
  monitor: 'monitor',
} as const satisfies Record<QuizConfig['view'], string>;

const QUIZ_TABS = {
  library: 'library',
  banks: 'banks',
  // In Progress and Completed are one Assigned list with the assigned-tab design.
  active: 'assigned',
  archive: 'assigned',
} as const satisfies Record<NonNullable<QuizConfig['managerTab']>, string>;

const VIDEO_SCREENS = {
  manager: 'library',
  create: 'create',
  results: 'results',
  monitor: 'monitor',
} as const satisfies Record<VideoActivityView, string>;

const GUIDED_SCREENS = {
  library: 'library',
  editor: 'editor',
  player: 'student',
  results: 'results',
} as const satisfies Record<GuidedLearningConfig['view'], string>;

const FLASHCARD_SCREENS = {
  library: 'library',
  present: 'present',
  results: 'results',
} as const satisfies Record<FlashcardsConfig['view'], string>;

const WRITING_SCREENS = {
  manager: 'library',
  monitor: 'monitor',
  results: 'results',
} as const satisfies Record<NonNullable<WritingConfig['view']>, string>;

const SCREENS: Partial<Record<WidgetType, readonly string[]>> = {
  quiz: [...Object.values(QUIZ_SCREENS), ...Object.values(QUIZ_TABS)],
  'video-activity': Object.values(VIDEO_SCREENS),
  'guided-learning': Object.values(GUIDED_SCREENS),
  flashcards: Object.values(FLASHCARD_SCREENS),
  writing: Object.values(WRITING_SCREENS),
};

// Views other threads are adding now; each entry goes in the PR that adds its scene.
const PENDING: Partial<Record<WidgetType, readonly string[]>> = {
  flashcards: ['monitor', 'present', 'results', 'student'],
  miniApp: ['monitor', 'student'],
  writing: ['library', 'editor'],
  'activity-wall': [
    'assigned',
    'editor',
    'assign',
    'monitor',
    'results',
    'student',
  ],
};

// Widgets whose Typical sample still opens on an empty library.
const PENDING_SEEDS: readonly WidgetType[] = ['miniApp'];

const expected = (type: WidgetType): string[] => [
  ...new Set([...CORE_VIEWS, ...(SCREENS[type] ?? [])]),
];

const offered = (type: WidgetType): Set<string> =>
  new Set((WIDGET_VIEWS[type] ?? []).map((v) => v.id));

describe('Playground views for assignment widgets', () => {
  it.each(ASSIGNMENT_WIDGETS)('%s offers every view it has', (type) => {
    const pending = new Set(PENDING[type] ?? []);
    const missing = expected(type).filter(
      (id) => !offered(type).has(id) && !pending.has(id)
    );
    expect(
      missing,
      `Add a Playground scene for each of these ${type} views`
    ).toEqual([]);
  });

  it.each(ASSIGNMENT_WIDGETS)(
    '%s lists no view as pending once it has a scene',
    (type) => {
      const done = (PENDING[type] ?? []).filter((id) => offered(type).has(id));
      expect(done, `Remove these from PENDING for ${type}`).toEqual([]);
    }
  );

  it.each(ASSIGNMENT_WIDGETS)(
    '%s opens its Typical sample on a library with items in it',
    (type) => {
      const seeded =
        Object.keys(WIDGET_FIXTURES[type]?.typical.firestoreDocs ?? {}).length >
        0;
      expect(seeded).toBe(!PENDING_SEEDS.includes(type));
    }
  );
});
