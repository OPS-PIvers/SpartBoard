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

const KIND_WIDGETS = {
  quiz: 'quiz',
  'video-activity': 'video-activity',
  'guided-learning': 'guided-learning',
  'mini-app': 'miniApp',
  flashcards: 'flashcards',
  writing: 'writing',
  'activity-wall': 'activity-wall',
} as const satisfies Record<AssignmentKind, WidgetType>;

const ASSIGNMENT_WIDGETS: WidgetType[] = Object.values(KIND_WIDGETS);

const CORE_VIEWS = [
  'library',
  'assigned',
  'editor',
  'assign',
  'monitor',
  'results',
  'student',
] as const;

const QUIZ_SCREENS = {
  manager: 'library',
  import: 'import',
  preview: 'preview',
  results: 'results',
  monitor: 'monitor',
} as const satisfies Record<QuizConfig['view'], string>;

const QUIZ_TABS = {
  library: 'library',
  banks: 'banks',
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

const WALL_VIEWS = [
  'library',
  'editor',
  'share',
  'moderation',
  'gallery',
  'student',
] as const;

const PENDING_SEEDS: readonly WidgetType[] = [];

const expected = (type: WidgetType): string[] =>
  type === 'activity-wall'
    ? [...WALL_VIEWS]
    : [...new Set([...CORE_VIEWS, ...(SCREENS[type] ?? [])])];

const offered = (type: WidgetType): Set<string> =>
  new Set((WIDGET_VIEWS[type] ?? []).map((v) => v.id));

describe('Playground views for assignment widgets', () => {
  it.each(ASSIGNMENT_WIDGETS)('%s offers every view it has', (type) => {
    const missing = expected(type).filter((id) => !offered(type).has(id));
    expect(
      missing,
      `Add a Playground scene for each of these ${type} views`
    ).toEqual([]);
  });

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
