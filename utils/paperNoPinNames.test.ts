import { beforeEach, describe, expect, it, vi } from 'vitest';
import { paperNoPinRecordNames } from '@/utils/paperNoPinNames';

const fetchNames = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  fetchAssignmentStudentNames: fetchNames,
}));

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
  });

describe('paperNoPinRecordNames', () => {
  beforeEach(() => {
    fetchNames.mockReset();
    fetchNames.mockResolvedValue(
      new Map([['uid-1', { givenName: 'Jane', familyName: 'Doe' }]])
    );
  });

  it('lists students Last, First from the class list', async () => {
    await expect(names([record('uid-1', '01')])).resolves.toBe('Doe, Jane');
    expect(fetchNames).toHaveBeenCalledWith('a1', ['class-1'], 'org', 't1');
  });

  it('never names the student who now holds the PIN', async () => {
    fetchNames.mockResolvedValue(
      new Map([['uid-2', { givenName: 'Sam', familyName: 'Roe' }]])
    );
    await expect(names([record('uid-1', '02')])).resolves.toBe(
      'Unnamed student'
    );
  });
});
