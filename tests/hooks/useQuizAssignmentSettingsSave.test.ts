import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizAssignmentSettingsSave } from '@/hooks/useQuizAssignmentSettingsSave';
import type { ClassRoster, QuizAssignment } from '@/types';

vi.mock('@/hooks/useAssignmentDetailActions', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/hooks/useAssignmentDetailActions')>();
  return {
    assignmentRowToTargetingValue: actual.assignmentRowToTargetingValue,
  };
});

type Args = Parameters<typeof useQuizAssignmentSettingsSave>[0];
type Patch = Parameters<
  ReturnType<ReturnType<typeof useQuizAssignmentSettingsSave>>
>[0];
type Extra = Parameters<
  ReturnType<ReturnType<typeof useQuizAssignmentSettingsSave>>
>[1];

const roster = (id: string): ClassRoster =>
  ({
    id,
    name: `Class ${id}`,
    students: [],
    classlinkClassId: `cl-${id}`,
  }) as unknown as ClassRoster;
const target = {
  id: 'a1',
  quizId: 'q1',
  quizTitle: 'Cells',
  rosterIds: ['r1', 'r2'],
} as QuizAssignment;

describe('useQuizAssignmentSettingsSave (Save in Assignment settings)', () => {
  const calls = {
    addToast: vi.fn(),
    updateAssignmentSettings: vi.fn(),
    setAssignmentRosters: vi.fn(),
    saveTargetingEdit: vi.fn(),
    setEditingAssignment: vi.fn(),
  };
  const save = (patch: Patch, extra?: Extra, inline = false) =>
    renderHook(() =>
      useQuizAssignmentSettingsSave({
        ...calls,
        user: { uid: 't1' } as Args['user'],
        orgId: 'org1',
        rosters: [roster('r1'), roster('r2')],
        assignments: [target],
        t: ((key: string, options: { count: number }) =>
          `${key}:${options.count}`) as unknown as Args['t'],
        liveTabWarnings: (a) => a,
      })
    ).result.current(target, inline)(patch, extra);

  beforeEach(() => {
    vi.clearAllMocks();
    calls.updateAssignmentSettings.mockResolvedValue(undefined);
    calls.setAssignmentRosters.mockResolvedValue(undefined);
    calls.saveTargetingEdit.mockResolvedValue({ skipped: [] });
  });

  it('saves a settings change and closes the dialog', async () => {
    await save({ className: 'Bio' });
    expect(calls.updateAssignmentSettings).toHaveBeenCalledWith(
      'a1',
      { className: 'Bio' },
      undefined
    );
    expect(calls.setAssignmentRosters).not.toHaveBeenCalled();
    expect(calls.saveTargetingEdit).not.toHaveBeenCalled();
    expect(calls.addToast).toHaveBeenCalledWith(
      'Assignment settings saved.',
      'success'
    );
    expect(calls.setEditingAssignment).toHaveBeenCalledWith(null);
  });

  it('stays open when it is the monitor’s own Settings screen', async () => {
    await save({ className: 'Bio' }, undefined, true);
    expect(calls.setEditingAssignment).not.toHaveBeenCalled();
  });

  it('names the classes that were unchecked', async () => {
    await save({ rosterIds: ['r1'] });
    expect(calls.updateAssignmentSettings).not.toHaveBeenCalled();
    expect(calls.setAssignmentRosters).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({ rosterIds: ['r1'] }),
      undefined,
      ['Class r2'],
      expect.anything(),
      'org1'
    );
  });

  it('saves modifications for the picked classes and counts skips', async () => {
    calls.saveTargetingEdit.mockResolvedValue({ skipped: [{}, {}] });
    const overridesByKey = { s1: { extraTimePct: 50 } };
    await save({ rosterIds: ['r1'] }, { overridesByKey } as unknown as Extra);
    expect(calls.saveTargetingEdit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1' }),
      't1',
      expect.objectContaining({ overridesByKey }),
      {
        rosters: [expect.objectContaining({ id: 'r1' })],
        selectedRosterIds: ['r1'],
      },
      undefined
    );
    expect(calls.addToast.mock.calls).toEqual([
      ['assignmentsHub.detail.editSkipped:2', 'warning'],
      ['Assignment settings saved.', 'success'],
    ]);
  });

  it('keeps the dialog open and hands the failure back', async () => {
    calls.updateAssignmentSettings.mockRejectedValue(new Error('offline'));
    await expect(save({ className: 'Bio' })).rejects.toThrow('offline');
    expect(calls.addToast).toHaveBeenCalledWith('offline', 'error');
    expect(calls.setEditingAssignment).not.toHaveBeenCalled();
  });
});
