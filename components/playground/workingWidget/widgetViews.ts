import type { WidgetType } from '@/types';

export type WidgetViewSurface = 'window' | 'page';

export interface WidgetViewOption {
  id: string;
  label: string;
  surface: WidgetViewSurface;
  inList?: boolean;
}

export const WIDGET_VIEW_DEFAULT = 'widget';

const w = (id: string, label: string): WidgetViewOption => ({
  id,
  label,
  surface: 'window',
});
const page = (id: string, label: string): WidgetViewOption => ({
  id,
  label,
  surface: 'page',
});

export const WIDGET_VIEWS: Partial<
  Record<WidgetType, readonly WidgetViewOption[]>
> = {
  quiz: [
    w('library', 'Library'),
    w('banks', 'Question banks'),
    w('assigned', 'Assigned'),
    w('monitor', 'Monitor'),
    w('monitor-classes', 'Monitor by class'),
    w('present', 'Present'),
    w('results', 'Results'),
    w('results-written', 'Results with written answers'),
    w('grader', 'Grader'),
    w('import', 'Import'),
    w('editor', 'Editor'),
    w('preview', 'Preview'),
    w('assign', 'Assign'),
    w('shared', 'Shared board copy'),
    page('student', 'Student view'),
  ],
  'video-activity': [
    w('library', 'Library'),
    w('assigned', 'Assigned'),
    w('monitor', 'Monitor'),
    w('monitor-classes', 'Monitor by class'),
    w('present', 'Present'),
    w('results', 'Results'),
    w('results-written', 'Results with written answers'),
    w('settings', 'Assignment settings'),
    w('create', 'Create'),
    w('editor', 'Editor'),
    w('assign', 'Assign'),
    w('shared', 'Shared board copy'),
    page('student', 'Student view'),
  ],
  writing: [
    w('library', 'Library'),
    w('editor', 'Editor'),
    w('assigned', 'Assigned'),
    w('monitor', 'Monitor'),
    w('results', 'Results'),
    w('grader', 'Grader'),
    w('assign', 'Assign'),
    page('student', 'Student view'),
    page('feedback', 'Student feedback'),
    w('peer-setup', 'Peer review setup'),
    page('peer-review', 'Student peer review'),
    page('peer-feedback', 'Student peer feedback'),
  ],
  flashcards: [
    w('library', 'Library'),
    w('assigned', 'Assigned'),
    w('monitor', 'Monitor'),
    w('monitor-study', 'Monitor a Study set'),
    w('present', 'Present'),
    w('results', 'Results'),
    w('editor', 'Editor'),
    w('assign', 'Assign'),
    page('student', 'Student view'),
    page('student-check', 'Student Check'),
    page('student-results', 'Student results'),
  ],
  miniApp: [
    w('library', 'Library'),
    w('assigned', 'Assigned'),
    w('monitor', 'Monitor'),
    w('results', 'Results'),
    w('editor', 'Editor'),
    w('try', 'Try as student'),
    w('assign', 'Assign'),
    page('student', 'Student view'),
    page('student-results', 'Student results'),
  ],
  'guided-learning': [
    w('library', 'Library'),
    w('assigned', 'Assigned'),
    w('monitor', 'Monitor'),
    w('results', 'Results'),
    { ...w('create', 'Create with AI'), inList: true },
    w('import', 'Import'),
    { ...page('editor', 'Editor'), inList: false },
    page('record', 'Record a tour'),
    w('assign', 'Assign'),
    { ...w('shared', 'Shared board copy'), inList: true },
    page('student', 'Student view'),
    page('question', 'Student question'),
  ],
  'activity-wall': [
    w('library', 'Library'),
    w('editor', 'Editor'),
    w('share', 'Share'),
    w('moderation', 'Moderation'),
    w('columns', 'Columns layout'),
    w('timeline', 'Timeline layout'),
    w('table', 'Table layout'),
    w('word-cloud', 'Word cloud layout'),
    w('map', 'Map layout'),
    page('gallery', 'Public gallery'),
    page('student', 'Student view'),
    page('composer', 'Student post composer'),
  ],
  review: [w('library', 'Library')],
};

export const LIVE_FLOW_WIDGETS: ReadonlySet<WidgetType> = new Set<WidgetType>([
  'quiz',
  'writing',
  'video-activity',
  'miniApp',
  'activity-wall',
  'flashcards',
  'guided-learning',
]);

export const pickableViews = (
  type: WidgetType,
  current?: string | null
): readonly WidgetViewOption[] => {
  const all = widgetViewsFor(type);
  if (!LIVE_FLOW_WIDGETS.has(type)) return all;
  return all.filter(
    (v) => (v.inList ?? v.surface === 'page') || v.id === current
  );
};

const VIEW_ID = /^[a-z0-9-]{1,40}$/;

export const widgetViewsFor = (type: WidgetType): readonly WidgetViewOption[] =>
  WIDGET_VIEWS[type] ?? [];

export const findWidgetView = (
  type: WidgetType,
  id: string | null | undefined
): WidgetViewOption | null => {
  if (!id || !VIEW_ID.test(id) || id === WIDGET_VIEW_DEFAULT) return null;
  return widgetViewsFor(type).find((v) => v.id === id) ?? null;
};
