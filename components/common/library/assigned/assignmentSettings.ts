import type {
  QuizAssignment,
  VideoActivityAssignment,
  WritingAssignmentRecord,
} from '@/types';
import { getAssignStepTitle } from '../assignStepper/assignSteps';
import {
  formatQuizAttemptsValue,
  formatQuizFeedbackValue,
  formatQuizIntegrityValue,
  type QuizRuleGates,
} from '../assignStepper/QuizRuleStepValues';
import {
  formatVideoAttemptsValue,
  formatVideoFeedbackValue,
  formatVideoIntegrityValue,
  formatVideoPlaybackValue,
  type VideoAssignRules,
} from '../assignStepper/VideoRuleStepValues';
import type { SettingItem } from './AssignmentSettingsCard';

// The header card's rows: what the teacher chose when assigning, in the assign wizard's own words.

const day = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
const dayTime = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/** Assigned date, due date and join code, which every kind shares. */
export function commonSettings(a: {
  createdAt: number;
  dueAt?: number | null;
  dueAtHasTime?: boolean;
  dueAtByRosterId?: Record<string, number>;
  code?: string;
}): SettingItem[] {
  const items: SettingItem[] = [{ label: 'Assigned', value: day(a.createdAt) }];
  const perClass = Object.values(a.dueAtByRosterId ?? {});
  if (perClass.length > 1 && new Set(perClass).size > 1)
    items.push({ label: 'Due', value: 'Differs by class' });
  else if (a.dueAt != null)
    items.push({
      label: 'Due',
      value: a.dueAtHasTime === false ? day(a.dueAt) : dayTime(a.dueAt),
    });
  if (a.code) items.push({ label: 'Join code', value: a.code });
  return items;
}

/** A quiz assignment's settings card rows. */
export function quizSettings(
  a: QuizAssignment,
  gates: QuizRuleGates
): SettingItem[] {
  const behavior = {
    sessionMode: a.sessionMode,
    sessionOptions: a.sessionOptions ?? {},
    attemptLimit: a.attemptLimit ?? null,
  };
  const title = (id: 'attempts' | 'integrity' | 'feedback') =>
    getAssignStepTitle(id, 'quiz', { kind: 'work' });
  const [assigned, ...rest] = commonSettings(a);
  return [
    assigned,
    ...rest.filter((i) => i.label === 'Due'),
    {
      label: 'Pace',
      value: a.sessionMode === 'student' ? 'Self-paced' : 'Teacher-paced',
    },
    {
      label: title('attempts'),
      value: formatQuizAttemptsValue(behavior, gates),
    },
    {
      label: title('integrity'),
      value: formatQuizIntegrityValue(behavior, gates),
    },
    {
      label: title('feedback'),
      value: formatQuizFeedbackValue(behavior, gates),
    },
    ...rest.filter((i) => i.label === 'Join code'),
  ];
}

const paceOf = (mode: string | undefined): SettingItem => ({
  label: 'Pace',
  value: mode === 'teacher' ? 'Teacher-paced' : 'Self-paced',
});

/** A video activity assignment's settings card rows. */
export function videoSettings(
  a: VideoActivityAssignment,
  pageProtectionsOn: boolean
): SettingItem[] {
  const o = a.sessionOptions ?? {};
  const rules: VideoAssignRules = {
    behavior: {
      sessionMode: a.sessionMode ?? 'student',
      sessionOptions: o,
      attemptLimit: o.attemptLimit ?? null,
    },
    player: a.sessionSettings,
  };
  const title = (id: 'attempts' | 'video' | 'integrity' | 'feedback') =>
    getAssignStepTitle(id, 'video', { kind: 'work' });
  return [
    ...commonSettings({
      createdAt: a.createdAt,
      dueAt: o.dueAt,
      dueAtHasTime: o.dueAtHasTime,
    }),
    paceOf(a.sessionMode),
    { label: title('attempts'), value: formatVideoAttemptsValue(rules) },
    { label: title('video'), value: formatVideoPlaybackValue(rules) },
    {
      label: title('integrity'),
      value: formatVideoIntegrityValue(rules, pageProtectionsOn),
    },
    { label: title('feedback'), value: formatVideoFeedbackValue(rules) },
  ];
}

/** A writing assignment's settings card rows; its writing rules live on the session. */
export function writingSettings(r: WritingAssignmentRecord): SettingItem[] {
  const due = Object.values(r.dueAtByClassId ?? {});
  return [
    ...commonSettings({
      createdAt: r.createdAt,
      dueAt: r.dueAt,
      dueAtByRosterId: due.length > 1 ? r.dueAtByClassId : undefined,
    }),
    ...(r.timeLimitMinutes
      ? [{ label: 'Time limit', value: `${r.timeLimitMinutes} min` }]
      : []),
  ];
}
