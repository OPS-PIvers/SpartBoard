import type {
  AssignmentMode,
  AssignmentModesConfig,
  AssignmentWidgetKey,
} from '@/types';

const ASSIGNMENT_WIDGET_KEYS: readonly AssignmentWidgetKey[] = [
  'quiz',
  'videoActivity',
  'miniApp',
  'guidedLearning',
];

const ASSIGNMENT_MODE_VALUES: readonly AssignmentMode[] = [
  'submissions',
  'view-only',
];

const isAssignmentWidgetKey = (key: string): key is AssignmentWidgetKey =>
  (ASSIGNMENT_WIDGET_KEYS as readonly string[]).includes(key);

const isAssignmentMode = (value: unknown): value is AssignmentMode =>
  typeof value === 'string' &&
  (ASSIGNMENT_MODE_VALUES as readonly string[]).includes(value);

const warnedDriftKeys = new Set<string>();

export const _resetAssignmentModesWarnings = (): void => {
  warnedDriftKeys.clear();
};

export const parseAssignmentModesConfig = (
  raw: unknown
): AssignmentModesConfig => {
  if (raw == null || typeof raw !== 'object') return {};

  const out: AssignmentModesConfig = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isAssignmentWidgetKey(key)) continue;
    if (!isAssignmentMode(value)) {
      const driftKey = `${key}:${String(value)}`;
      if (!warnedDriftKeys.has(driftKey)) {
        warnedDriftKeys.add(driftKey);
        console.warn(
          `[assignmentModesConfig] Unrecognized mode value for widget ${key}: ${String(value)}`
        );
      }
      continue;
    }
    out[key] = value;
  }
  return out;
};

export const resolveAssignmentMode = (
  rawConfig: unknown,
  widget: AssignmentWidgetKey
): AssignmentMode =>
  parseAssignmentModesConfig(rawConfig)[widget] ?? 'submissions';
