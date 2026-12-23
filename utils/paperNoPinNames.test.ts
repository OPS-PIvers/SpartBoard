import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassRoster } from '@/types';
import { paperNoPinRecordNames } from '@/utils/paperNoPinNames';

const fetchNames = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  fetchAssignmentStudentNames: fetchNames,
}));

const rosters = [
  {
    id: 'r1',
    name: 'Period 1',
    students: [{ id: 's2', firstName: 'Sam', lastName: 'Roe', pin: '02' }],
  },
] as unknown as ClassRoster[];

const record = (studentUid: string, pin: string) => ({
  studentUid,
  classId: 'class-1',
  pin,
  classPeriod: 'Period 1',
});

const names = (records: ReturnType<typeof record>[]) =>
  paperNoPinRecordNames(records, {
    assignmentId: 'a1',
    orgId: 'org',
    teacherUid: 't1',
    rosters,
  });

describe('paperNoPinRecordNames', () => {
  beforeEach(() => {
    fetchNames.mockReset();
    fetchNames.mockResolvedValue(
      new Map([['uid-1', { givenName: 'Jane', familyName: 'Doe' }]])
    );
  });

  it('lists students Last, First from the class list or the roster PIN', async () => {
    await expect(
      names([record('uid-2', '02'), record('uid-1', '01')])
    ).resolves.toBe('Doe, Jane; Roe, Sam');
    expect(fetchNames).toHaveBeenCalledWith('a1', ['class-1'], 'org', 't1');
  });

  it('keeps a student it cannot name in the list', async () => {
    await expect(names([record('uid-3', '99')])).resolves.toBe(
      'Unnamed student'
    );
  });
});
