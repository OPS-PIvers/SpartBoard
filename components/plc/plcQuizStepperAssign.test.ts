import { describe, expect, it, vi } from 'vitest';
import type { ClassRoster, QuizBehaviorSettings } from '@/types';
import { defaultAvailability } from '@/utils/assignAvailability';
import { saveAttemptPolicy } from '@/hooks/gradebook/useGradebookColumnWrites';
import {
  planPlcQuizStepperAssign,
  plcStepperCreateFields,
  savePlcStepperFinalScore,
} from './plcQuizStepperAssign';

vi.mock('@/hooks/gradebook/useGradebookColumnWrites', () => ({
  saveAttemptPolicy: vi.fn().mockResolvedValue(undefined),
}));

const roster = (id: string, classlinkClassId: string): ClassRoster => ({
  id,
  name: id,
  driveFileId: null,
  studentCount: 1,
  createdAt: 0,
  classlinkClassId,
  bellPeriod: { buildingId: 'high', periodId: 'P1' },
  students: [
    {
      id: `${id}-s`,
      firstName: 'A',
      lastName: 'B',
      pin: '1',
      classLinkSourcedId: `SID-${id}`,
    },
  ],
});

const rosters = [roster('r1', 'cl-1'), roster('r2', 'cl-2')];
const now = new Date(2026, 9, 8, 9, 0);
const bellWindow = () => ({
  openAt: new Date(2026, 9, 8, 8, 0).getTime(),
  closeAt: new Date(2026, 9, 8, 9, 0).getTime(),
});

describe('planPlcQuizStepperAssign', () => {
  it('Manual with one class gets a closed assessment gate and no dates', () => {
    const plan = planPlcQuizStepperAssign({
      classes: { classIds: ['r1'], studentsByClass: {} },
      when: { mode: 'manual', availability: defaultAvailability(now, true) },
      rosters,
      bellWindow,
    });
    expect(plan.rosters.map((r) => r.id)).toEqual(['r1']);
    expect(plan.periodGate?.accessMode).toBe('assessment');
    expect(plan.periodGate?.periodAccess['cl-1']).toMatchObject({
      state: 'closed',
    });
    expect(plan.dueAt).toBeNull();
    expect(plan.mixed.targeting.openAt ?? null).toBeNull();
  });

  it('Scheduled without bell periods still gates each class', () => {
    const plan = planPlcQuizStepperAssign({
      classes: { classIds: ['r1', 'r2'], studentsByClass: {} },
      when: {
        mode: 'scheduled',
        availability: defaultAvailability(now, false),
      },
      rosters,
      bellWindow: undefined,
    });
    expect(plan.periodGate?.accessMode).toBe('assignment');
    expect(Object.keys(plan.periodGate?.periodAccess ?? {})).toHaveLength(2);
    expect(plan.rosters).toHaveLength(2);
  });

  it('narrows a class to its picked students and drops picks for unpicked classes', () => {
    const plan = planPlcQuizStepperAssign({
      classes: {
        classIds: ['r1'],
        studentsByClass: {
          r1: [{ kind: 'classlink', sourcedId: 'SID-r1' }],
          r2: [{ kind: 'classlink', sourcedId: 'SID-r2' }],
        },
      },
      when: { mode: 'manual', availability: defaultAvailability(now, true) },
      rosters,
      bellWindow,
    });
    expect(plan.mixed.studentTargetClassIds).toEqual(['cl-1']);
    expect(plan.mixed.targeting.targetStudents).toEqual([
      { kind: 'classlink', sourcedId: 'SID-r1' },
    ]);
  });
});

describe('savePlcStepperFinalScore', () => {
  const behavior = (
    finalScore: QuizBehaviorSettings['finalScore'],
    attemptLimit: number | null
  ) => ({ finalScore, attemptLimit }) as QuizBehaviorSettings;
  const save = (b: QuizBehaviorSettings) =>
    savePlcStepperFinalScore({
      uid: 'u1',
      assignmentId: 'a1',
      behavior: b,
      logScope: 'test',
    });

  it('saves a non-latest final score when more than one attempt is allowed', () => {
    vi.mocked(saveAttemptPolicy).mockClear();
    save(behavior('average', null));
    expect(saveAttemptPolicy).toHaveBeenCalledWith(
      'u1',
      'a1',
      'quiz',
      'average'
    );
  });

  it('skips latest and single-attempt assigns', () => {
    vi.mocked(saveAttemptPolicy).mockClear();
    save(behavior('latest', 3));
    save(behavior(undefined, 3));
    save(behavior('highest', 1));
    expect(saveAttemptPolicy).not.toHaveBeenCalled();
  });
});

describe('plcStepperCreateFields', () => {
  const fields = () => {
    const plan = planPlcQuizStepperAssign({
      classes: { classIds: ['r1'], studentsByClass: {} },
      when: { mode: 'manual', availability: defaultAvailability(now, true) },
      rosters,
      bellWindow: undefined,
    });
    return plcStepperCreateFields(plan, rosters, {
      behavior: { sessionMode: 'student', sessionOptions: {}, attemptLimit: 1 },
      teacherName: 'Ms. Lee',
      content: { questions: [], driveFileId: 'live', frozenDriveFileId: 'fz' },
      assignmentMode: 'submissions',
      plcLinkage: { id: 'plc-1', name: 'Team', memberEmails: [] },
      translationIndex: {},
    });
  };

  it('writes the Quiz widget fields: lenient answers, translations, frozen copy', () => {
    const { settings, options } = fields();
    expect(options.lenientTranslatedFib).toBe(true);
    expect(options.translationIndex).toEqual({});
    expect(options.mode).toBe('submissions');
    expect(settings.frozenDriveFileId).toBe('fz');
    expect(settings.plc?.id).toBe('plc-1');
    // Manual with one class is gated per period, so it opens with its gate.
    expect(options.initialStatus).toBe('active');
    expect(options.accessMode).toBe('assessment');
  });
});
