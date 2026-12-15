import type {
  FlashcardAssignment,
  FlashcardCardSelection,
  QuizAssignment,
  VideoActivityAssignment,
  WritingAssignmentRecord,
  WritingAssignmentSession,
} from '@/types';
import { FLASHCARD_MODE_OPTIONS } from '@/components/widgets/Flashcards/utils/flashcardAssignOptions';
import { KIND_SWITCH_OPTIONS } from '../assignStepper/assignTopSwitchOptions';
import {
  DEFAULT_FLASHCARD_CHECK_RULES,
  flashcardRulesToBehavior,
} from '../assignStepper/flashcardsRuleValues';
import {
  DEFAULT_WRITING_RULES,
  formatWritingIntegrityValue,
  formatWritingRulesValue,
} from '../assignStepper/writingAssignValues';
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

/** A writing assignment's settings card rows; its rules come from the session once read. */
export function writingSettings(
  r: WritingAssignmentRecord,
  session?: Pick<
    WritingAssignmentSession,
    | 'allowPaste'
    | 'spellCheck'
    | 'timeLimitMinutes'
    | 'tabWarningsEnabled'
    | 'focusLevel'
    | 'blockPrint'
  > | null
): SettingItem[] {
  const due = Object.values(r.dueAtByClassId ?? {});
  const title = (id: 'writing' | 'integrity') =>
    getAssignStepTitle(id, 'writing', { kind: 'work' });
  const minutes = session?.timeLimitMinutes ?? r.timeLimitMinutes ?? null;
  return [
    ...commonSettings({
      createdAt: r.createdAt,
      dueAt: r.dueAt,
      dueAtByRosterId: due.length > 1 ? r.dueAtByClassId : undefined,
    }),
    ...(session
      ? [
          {
            label: title('writing'),
            value: formatWritingRulesValue({
              ...DEFAULT_WRITING_RULES,
              allowPaste: session.allowPaste,
              spellCheck: session.spellCheck,
              timeLimitMinutes: minutes,
            }),
          },
          {
            label: title('integrity'),
            value: formatWritingIntegrityValue({
              tabWarningsEnabled: session.tabWarningsEnabled ?? false,
              focusLevel: session.focusLevel === 'lock' ? 'lock' : undefined,
              blockPrint: session.blockPrint ?? false,
            }),
          },
        ]
      : minutes
        ? [{ label: 'Time limit', value: `${minutes} min` }]
        : []),
  ];
}

const typeOf = (work: boolean): SettingItem => ({
  label: 'Type',
  value:
    KIND_SWITCH_OPTIONS.find((o) => o.value === (work ? 'work' : 'resource'))
      ?.label ?? '',
});

const cardsOf = (sel: FlashcardCardSelection | undefined): string => {
  if (sel?.mode === 'random')
    return `${sel.count} random ${sel.count === 1 ? 'card' : 'cards'}`;
  if (sel?.mode === 'pick')
    return `${sel.cardIds.length} chosen ${sel.cardIds.length === 1 ? 'card' : 'cards'}`;
  return 'All cards';
};

/** A Flashcards assignment's rows; a Check adds its cards, mode and rule steps. */
export function flashcardSettings(
  a: FlashcardAssignment,
  gates: QuizRuleGates
): SettingItem[] {
  const [assigned, ...rest] = commonSettings(a);
  if (a.kind !== 'check') return [assigned, typeOf(false), ...rest];
  const behavior = flashcardRulesToBehavior(
    a.rules ?? DEFAULT_FLASHCARD_CHECK_RULES
  );
  const ctx = { ...gates, flashcards: true };
  const title = (
    id: 'cards' | 'check' | 'attempts' | 'integrity' | 'feedback'
  ) => getAssignStepTitle(id, 'flashcards', { kind: 'work' });
  const mode =
    a.checkMode === 'speak'
      ? 'Speak'
      : FLASHCARD_MODE_OPTIONS.find((o) => o.value === a.checkMode)?.label;
  return [
    assigned,
    typeOf(true),
    ...rest.filter((i) => i.label === 'Due'),
    { label: title('cards'), value: cardsOf(a.cardSelection) },
    ...(mode ? [{ label: title('check'), value: mode }] : []),
    { label: title('attempts'), value: formatQuizAttemptsValue(behavior, ctx) },
    {
      label: title('integrity'),
      value: formatQuizIntegrityValue(behavior, gates),
    },
    {
      label: title('feedback'),
      value: formatQuizFeedbackValue(behavior, {
        ...ctx,
        scoreOnSubmitOn: true,
      }),
    },
    ...rest.filter((i) => i.label === 'Join code'),
  ];
}
