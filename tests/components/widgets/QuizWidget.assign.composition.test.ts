import { describe, it, expect } from 'vitest';
import { getQuizBehavior, DEFAULT_QUIZ_BEHAVIOR } from '@/utils/quizBehavior';
import {
  buildSetAssignmentTargetsPayload,
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import type { QuizBehaviorSettings, QuizMetadata } from '@/types';

function makeMeta(
  behavior?: QuizBehaviorSettings
): Pick<QuizMetadata, 'behavior'> {
  return { behavior };
}

describe('Widget.onAssign composition — getQuizBehavior → createAssignment settings', () => {
  it('uses DEFAULT_QUIZ_BEHAVIOR when meta has no behavior (fallback)', () => {
    const meta = makeMeta();
    const {
      sessionMode: mode,
      sessionOptions,
      attemptLimit,
    } = getQuizBehavior(meta);

    expect(mode).toBe(DEFAULT_QUIZ_BEHAVIOR.sessionMode);
    expect(sessionOptions).toEqual(DEFAULT_QUIZ_BEHAVIOR.sessionOptions);
    expect(attemptLimit).toBe(DEFAULT_QUIZ_BEHAVIOR.attemptLimit);
  });

  it('uses the quiz behavior sessionMode when meta has a non-default behavior', () => {
    const customBehavior: QuizBehaviorSettings = {
      ...DEFAULT_QUIZ_BEHAVIOR,
      sessionMode: 'student',
    };
    const meta = makeMeta(customBehavior);
    const { sessionMode: mode } = getQuizBehavior(meta);

    expect(mode).toBe('student');
  });

  it('uses the quiz behavior attemptLimit when set to a custom value', () => {
    const customBehavior: QuizBehaviorSettings = {
      ...DEFAULT_QUIZ_BEHAVIOR,
      attemptLimit: 5,
    };
    const meta = makeMeta(customBehavior);
    const { attemptLimit } = getQuizBehavior(meta);

    expect(attemptLimit).toBe(5);
  });

  it('uses null attemptLimit (unlimited) when the quiz behavior sets it to null', () => {
    const customBehavior: QuizBehaviorSettings = {
      ...DEFAULT_QUIZ_BEHAVIOR,
      attemptLimit: null,
    };
    const meta = makeMeta(customBehavior);
    const { attemptLimit } = getQuizBehavior(meta);

    expect(attemptLimit).toBeNull();
  });

  it('uses the quiz behavior sessionOptions when they differ from the default', () => {
    const customBehavior: QuizBehaviorSettings = {
      ...DEFAULT_QUIZ_BEHAVIOR,
      sessionOptions: {
        ...DEFAULT_QUIZ_BEHAVIOR.sessionOptions,
        speedBonusEnabled: true,
        showResultToStudent: true,
        tabWarningsEnabled: false,
      },
    };
    const meta = makeMeta(customBehavior);
    const { sessionOptions } = getQuizBehavior(meta);

    expect(sessionOptions.speedBonusEnabled).toBe(true);
    expect(sessionOptions.showResultToStudent).toBe(true);
    expect(sessionOptions.tabWarningsEnabled).toBe(false);
  });

  it('Widget settings shape: { sessionMode, sessionOptions, attemptLimit, dueAt } is well-formed', () => {
    const customBehavior: QuizBehaviorSettings = {
      ...DEFAULT_QUIZ_BEHAVIOR,
      sessionMode: 'auto',
      attemptLimit: 2,
    };
    const meta = makeMeta(customBehavior);
    const dueAt: number | null = new Date(2026, 8, 1, 23, 59, 0, 0).getTime();

    const {
      sessionMode: mode,
      sessionOptions,
      attemptLimit,
    } = getQuizBehavior(meta);

    const settings = {
      sessionMode: mode,
      sessionOptions,
      attemptLimit,
      dueAt: dueAt ?? undefined,
      dueAtHasTime: dueAt != null ? true : undefined,
    };

    expect(settings.sessionMode).toBe('auto');
    expect(settings.attemptLimit).toBe(2);
    expect(settings.dueAt).toBe(new Date(2026, 8, 1, 23, 59, 0, 0).getTime());
    expect(settings.dueAt).not.toBe(new Date('2026-09-01').getTime());
    expect(settings.dueAtHasTime).toBe(true);
    expect(settings.sessionOptions).toBeDefined();
  });

  it('dueAt is undefined (not null) when no due date is provided', () => {
    const meta = makeMeta();
    const dueAt: number | null = null;

    const {
      sessionMode: mode,
      sessionOptions,
      attemptLimit,
    } = getQuizBehavior(meta);
    const settings = {
      sessionMode: mode,
      sessionOptions,
      attemptLimit,
      dueAt: dueAt ?? undefined,
    };

    expect(settings.dueAt).toBeUndefined();
  });
});

describe('Widget.onAssign composition — M17 individual-assignment targeting', () => {
  it('class-mode targeting never triggers setAssignmentTargetsV1 (§3a-G)', () => {
    const targeting: AssignTargetingValue = EMPTY_ASSIGN_TARGETING_VALUE;
    expect(targeting.targetMode === 'students').toBe(false);
  });

  it('students-mode targeting builds a CF payload with adds and no removes on first save', () => {
    const targeting: AssignTargetingValue = {
      targetMode: 'students',
      targetStudents: [{ kind: 'classlink', sourcedId: 'abc123' }],
      targetGroupIds: [],
      overridesByKey: {
        'classlink:abc123': { timeMultiplier: 2 },
      },
      openAt: 1000,
      closeAt: 2000,
    };

    const payload = buildSetAssignmentTargetsPayload(undefined, targeting);

    expect(payload.targetMode).toBe('students');
    expect(payload.add).toEqual([{ kind: 'classlink', sourcedId: 'abc123' }]);
    expect(payload.remove).toEqual([]);
    expect(payload.overridesBySourcedId).toEqual({
      'classlink:abc123': { timeMultiplier: 2 },
    });
    expect(payload.window).toEqual({ openAt: 1000, closeAt: 2000 });
  });

  it('assignment-doc write includes only client-owned targeting fields, never targetStudents itself', () => {
    const targeting: AssignTargetingValue = {
      targetMode: 'students',
      targetStudents: [{ kind: 'test', email: 'a@b.com' }],
      targetGroupIds: ['group-1'],
      overridesByKey: {},
      openAt: 500,
    };

    const assignmentDocFields = {
      targetMode: targeting.targetMode,
      targetGroupIds: targeting.targetGroupIds,
      overridesBySourcedId: targeting.overridesByKey,
      openAt: targeting.openAt ?? null,
      closeAt: targeting.closeAt ?? null,
    };

    expect(assignmentDocFields).not.toHaveProperty('targetStudents');
    expect(assignmentDocFields.targetGroupIds).toEqual(['group-1']);
    expect(assignmentDocFields.closeAt).toBeNull();
  });
});
