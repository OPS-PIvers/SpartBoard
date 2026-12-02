import {
  WidgetType,
  WidgetConfig,
  TimeToolConfig,
  SoundConfig,
  TrafficConfig,
  RandomConfig,
  PollConfig,
  GradeLevel,
} from '@/types';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { ALL_GRADE_LEVELS } from '@/config/widgetGradeLevels';
import {
  timeToolClockPatch,
  type TimeToolClockFields,
} from '@/utils/timeToolClock';
import { showsLibraryItem } from '@/utils/boardItemPicks';

// Sorts by canonical grade-band order, not string order (digits sort before 'K').
export function formatGradeLevelsLabel(gradeLevels: GradeLevel[]): string {
  if (gradeLevels.length === 0) return 'None';
  if (gradeLevels.length >= ALL_GRADE_LEVELS.length) return 'Universal';
  return [...gradeLevels]
    .sort((a, b) => ALL_GRADE_LEVELS.indexOf(a) - ALL_GRADE_LEVELS.indexOf(b))
    .map((l) => l.toUpperCase())
    .join(', ');
}

// Saved routines hold a copy of the quick-tool config, so a running timer is stamped from its duration at launch.
export function prepareLaunchConfig<T extends object>(
  type: string,
  config: T | undefined,
  now: number = Date.now()
): T | undefined {
  // Routine steps are board content, so a launched library widget starts empty.
  if (showsLibraryItem(type)) return undefined;
  if (type !== 'time-tool' || !config) return config;
  const timer: Partial<TimeToolConfig> = config;
  if (timer.isRunning !== true) return config;
  return {
    ...config,
    ...timeToolClockPatch(timer as TimeToolClockFields, {
      type: 'restart',
      now,
    }),
  };
}

export const QUICK_TOOLS: {
  label: string;
  type: WidgetType | 'none';
  config?: WidgetConfig;
}[] = [
  { label: 'None', type: 'none' },
  {
    label: 'Timer (1 min)',
    type: 'time-tool',
    config: {
      ...(WIDGET_DEFAULTS['time-tool'].config as TimeToolConfig),
      mode: 'timer',
      duration: 60,
      elapsedTime: 60,
      isRunning: true,
    },
  },
  {
    label: 'Timer (2 min)',
    type: 'time-tool',
    config: {
      ...(WIDGET_DEFAULTS['time-tool'].config as TimeToolConfig),
      mode: 'timer',
      duration: 120,
      elapsedTime: 120,
      isRunning: true,
    },
  },
  {
    label: 'Timer (5 min)',
    type: 'time-tool',
    config: {
      ...(WIDGET_DEFAULTS['time-tool'].config as TimeToolConfig),
      mode: 'timer',
      duration: 300,
      elapsedTime: 300,
      isRunning: true,
    },
  },
  {
    label: 'Stopwatch',
    type: 'time-tool',
    config: {
      ...(WIDGET_DEFAULTS['time-tool'].config as TimeToolConfig),
      mode: 'stopwatch',
      elapsedTime: 0,
      isRunning: true,
    },
  },
  {
    label: 'Noise Meter',
    type: 'sound',
    config: {
      ...(WIDGET_DEFAULTS['sound'].config as SoundConfig),
      sensitivity: 50,
      visual: 'balls',
    },
  },
  {
    label: 'Traffic Light',
    type: 'traffic',
    config: {
      ...(WIDGET_DEFAULTS['traffic'].config as TrafficConfig),
      active: 'red',
    },
  },
  {
    label: 'Random Picker',
    type: 'random',
    config: {
      ...(WIDGET_DEFAULTS['random'].config as RandomConfig),
      mode: 'spinner',
    },
  },
  {
    label: 'Poll',
    type: 'poll',
    config: {
      ...(WIDGET_DEFAULTS['poll'].config as PollConfig),
      question: '',
      options: [],
    },
  },
];
