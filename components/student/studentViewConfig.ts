export type StudentViewCompatibility =
  'read-only' | 'limited' | 'not-compatible';

export interface StudentViewWidgetCompatibilityConfig {
  readOnlyCompatible: string[];
  limitedSupport: string[];
  notCompatible: string[];
}

export const STUDENT_VIEW_WIDGET_COMPATIBILITY: StudentViewWidgetCompatibilityConfig =
  {
    readOnlyCompatible: [
      'clock',
      'time-tool',
      'traffic',
      'text',
      'embed',
      'qr',
      'weather',
      'schedule',
      'calendar',
      'drawing',
      'poll',
    ],
    limitedSupport: ['traffic', 'dice', 'random', 'miniApp'],
    notCompatible: [
      'checklist',
      'scoreboard',
      'expectations',
      'lunchCount',
      'classes',
      'sound',
      'webcam',
    ],
  };
