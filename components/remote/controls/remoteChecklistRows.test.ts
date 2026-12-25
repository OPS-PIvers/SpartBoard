import { describe, expect, it } from 'vitest';
import type { ChecklistConfig } from '@/types';
import { checklistStudents } from '@/components/widgets/Checklist/checklistStudents';
import {
  checklistCompletion,
  remoteChecklistRows,
} from './remoteChecklistRows';

const roster = [
  { id: 's1', firstName: 'Ada', lastName: 'Lee' },
  { id: 's2', firstName: 'Ben', lastName: 'Ortiz' },
];
const config = {
  mode: 'roster',
  items: [{ id: 'old', text: 'Old task', completed: false }],
  completedNames: ['s2', 'elsewhere'],
} as unknown as ChecklistConfig;

describe('remote checklist in class roster mode', () => {
  const students = checklistStudents(config, roster, null);

  it('lists the students, not the old manual tasks', () => {
    expect(remoteChecklistRows(config, students)).toEqual([
      { id: 's1', text: 'Ada Lee', completed: false },
      { id: 's2', text: 'Ben Ortiz', completed: true },
    ]);
  });

  it('checks students off and leaves the tasks and other groups alone', () => {
    const toggled = checklistCompletion(
      config,
      (id, was) => (id === 's1' ? !was : was),
      students
    );
    expect(toggled).toEqual({ completedNames: ['elsewhere', 's1', 's2'] });
    expect(checklistCompletion(config, () => false, students)).toEqual({
      completedNames: ['elsewhere'],
    });
  });

  it('still checks manual tasks', () => {
    const manual = { ...config, mode: 'manual' } as ChecklistConfig;
    expect(checklistCompletion(manual, () => true, [])).toEqual({
      items: [{ id: 'old', text: 'Old task', completed: true }],
    });
  });
});
