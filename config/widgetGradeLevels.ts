import {
  WidgetType,
  GradeLevel,
  GradeFilter,
  InternalToolType,
  FeaturePermission,
} from '@/types';

export const ALL_GRADE_LEVELS: GradeLevel[] = ['k-2', '3-5', '6-8', '9-12'];

export const WIDGET_GRADE_LEVELS: Record<
  WidgetType | InternalToolType,
  GradeLevel[]
> = {
  url: ALL_GRADE_LEVELS,
  soundboard: ALL_GRADE_LEVELS,
  clock: ALL_GRADE_LEVELS,
  'time-tool': ALL_GRADE_LEVELS,

  traffic: ['k-2', '3-5'],
  expectations: ALL_GRADE_LEVELS,
  sound: ALL_GRADE_LEVELS,

  text: ALL_GRADE_LEVELS,
  checklist: ALL_GRADE_LEVELS,
  qr: ['6-8', '9-12'],

  random: ALL_GRADE_LEVELS,
  dice: ['k-2', '3-5'],

  drawing: ['k-2', '3-5'],
  webcam: ALL_GRADE_LEVELS,

  poll: ['6-8', '9-12'],
  'activity-wall': ALL_GRADE_LEVELS,
  scoreboard: ALL_GRADE_LEVELS,
  embed: ['6-8', '9-12'],

  schedule: ALL_GRADE_LEVELS,
  calendar: ALL_GRADE_LEVELS,
  weather: ALL_GRADE_LEVELS,
  lunchCount: ['k-2', '3-5'],
  classes: ALL_GRADE_LEVELS,
  instructionalRoutines: ALL_GRADE_LEVELS,
  miniApp: ALL_GRADE_LEVELS,
  materials: ALL_GRADE_LEVELS,
  stickers: ALL_GRADE_LEVELS,
  sticker: [],
  'seating-chart': ALL_GRADE_LEVELS,
  catalyst: ALL_GRADE_LEVELS,
  'catalyst-instruction': [],
  'catalyst-visual': [],
  smartNotebook: ALL_GRADE_LEVELS,
  recessGear: ['k-2', '3-5'],
  pdf: ALL_GRADE_LEVELS,
  quiz: ALL_GRADE_LEVELS,
  review: ALL_GRADE_LEVELS,
  routineGuide: ALL_GRADE_LEVELS,
  'arts-letters-agenda': ALL_GRADE_LEVELS,
  focus: ['3-5', '6-8', '9-12'],
  writing: ['3-5', '6-8', '9-12'],
  agenda: ['6-8', '9-12'],
  'ai-responsible-use': ['3-5', '6-8', '9-12'],
  'talking-tool': ALL_GRADE_LEVELS,
  breathing: ALL_GRADE_LEVELS,
  record: ALL_GRADE_LEVELS,
  magic: ALL_GRADE_LEVELS,
  remote: ALL_GRADE_LEVELS,
  mathTools: ALL_GRADE_LEVELS,
  mathTool: [],
  nextUp: ALL_GRADE_LEVELS,
  onboarding: ALL_GRADE_LEVELS,
  countdown: ALL_GRADE_LEVELS,
  music: ALL_GRADE_LEVELS,
  'car-rider-pro': ALL_GRADE_LEVELS,
  'blending-board': ALL_GRADE_LEVELS,
  'first-5': ALL_GRADE_LEVELS,
  'specialist-schedule': ['k-2', '3-5', '6-8'],
  'graphic-organizer': ['k-2', '3-5', '6-8'],
  'concept-web': ['k-2', '3-5', '6-8', '9-12'],
  'reveal-grid': ALL_GRADE_LEVELS,
  numberLine: ALL_GRADE_LEVELS,
  'syntax-framer': ALL_GRADE_LEVELS,
  'hotspot-image': ALL_GRADE_LEVELS,
  'starter-pack': ALL_GRADE_LEVELS,
  'video-activity': ALL_GRADE_LEVELS,
  'guided-learning': ALL_GRADE_LEVELS,
  'custom-widget': ALL_GRADE_LEVELS,
  'work-symbols': ALL_GRADE_LEVELS,
  'blooms-taxonomy': ALL_GRADE_LEVELS,
  'blooms-detail': ALL_GRADE_LEVELS,
  'need-do-put-then': ALL_GRADE_LEVELS,
  stations: ALL_GRADE_LEVELS,
  flashcards: ALL_GRADE_LEVELS,
  projects: ['3-5', '6-8', '9-12'],
};

export function getWidgetGradeLevels(
  widgetType: WidgetType | InternalToolType
): GradeLevel[] {
  const levels = Object.hasOwn(WIDGET_GRADE_LEVELS, widgetType)
    ? WIDGET_GRADE_LEVELS[widgetType]
    : undefined;

  if (!levels && process.env.NODE_ENV === 'development') {
    console.warn(
      `Widget "${widgetType}" is missing from WIDGET_GRADE_LEVELS configuration. Defaulting to ALL_GRADE_LEVELS.`
    );
  }

  const safeLevels = (levels ?? ALL_GRADE_LEVELS).filter(
    (l) => l !== ('universal' as string)
  );

  if (safeLevels.length === 0) return ALL_GRADE_LEVELS;

  return safeLevels;
}

export function matchesUserBuilding(
  type: WidgetType | InternalToolType,
  userGradeLevels: GradeLevel[],
  featurePermissions: FeaturePermission[]
): boolean {
  if (userGradeLevels.length === 0) return true;
  const permission = featurePermissions.find((p) => p.widgetType === type);
  const permLevels = permission?.gradeLevels;
  const levels =
    permLevels && permLevels.length > 0
      ? permLevels
      : getWidgetGradeLevels(type);
  return levels.some((l) => userGradeLevels.includes(l));
}

export function widgetMatchesGradeFilter(
  widgetType: WidgetType | InternalToolType,
  filter: GradeFilter
): boolean {
  if (filter === 'all') return true;

  const levels = getWidgetGradeLevels(widgetType);

  return levels.includes(filter);
}

const GRADE_RANGE_BOUNDS: Record<GradeLevel, [string, string]> = {
  'k-2': ['K', '2'],
  '3-5': ['3', '5'],
  '6-8': ['6', '8'],
  '9-12': ['9', '12'],
};

export function formatGradeRange(levels: GradeLevel[]): string {
  const spans: [string, string][] = [];
  let previousIndex = -2;
  ALL_GRADE_LEVELS.forEach((level, index) => {
    if (!levels.includes(level)) return;
    const [start, end] = GRADE_RANGE_BOUNDS[level];
    if (index === previousIndex + 1 && spans.length > 0) {
      spans[spans.length - 1][1] = end;
    } else {
      spans.push([start, end]);
    }
    previousIndex = index;
  });
  return spans.map(([start, end]) => `${start}-${end}`).join(', ');
}
