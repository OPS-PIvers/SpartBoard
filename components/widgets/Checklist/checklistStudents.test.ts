import { describe, expect, it } from 'vitest';
import type { ChecklistConfig } from '@/types';
import { checkOffCurrent } from '@/utils/checklistCurrent';
import { checklistStudents } from './checklistStudents';

const config: ChecklistConfig = {
  items: [],
  mode: 'roster',
  rosterMode: 'custom',
  firstNames: 'Alex\nAlex\nSam',
  lastNames: '',
};

describe('checklistStudents with a typed name list', () => {
  it('gives two students with the same name their own ids', () => {
    const students = checklistStudents(config, null, null);
    expect(students.map((s) => s.label)).toEqual(['Alex', 'Alex', 'Sam']);
    expect(new Set(students.map((s) => s.id)).size).toBe(3);
    expect(students[0].id).toBe('Alex');
  });

  it('checks off each Alex in turn', () => {
    const students = checklistStudents(config, null, null);
    let next: ChecklistConfig = config;
    next = { ...next, ...checkOffCurrent(next)?.patch };
    expect(next.completedNames).toEqual([students[0].id]);
    next = { ...next, ...checkOffCurrent(next)?.patch };
    expect(next.completedNames).toEqual([students[0].id, students[1].id]);
  });
});
