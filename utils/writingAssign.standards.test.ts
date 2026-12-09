import { describe, expect, it } from 'vitest';
import type { ClassRoster } from '@/types';
import { buildWritingAssignSubmission } from './writingAssign';
import { EMPTY_ASSIGN_TARGETING_VALUE } from './studentTargetRef';

const roster = {
  id: 'r1',
  name: 'Period 1',
  classlinkClassId: 'CL-1',
  students: [],
} as unknown as ClassRoster;

const base = {
  itemId: 'w1',
  rosters: [roster],
  classes: { classIds: ['r1'], studentsByClass: {} },
  targeting: EMPTY_ASSIGN_TARGETING_VALUE,
  settings: {
    allowPaste: false,
    recordingNotice: true,
    studentCanViewRecord: false,
    spellCheck: true,
    timeLimitMinutes: null,
    tabWarningsEnabled: true,
    blockPrint: false,
  },
};

const tag = { id: 'std-1', kind: 'standard' as const, label: 'Theme' };

describe('buildWritingAssignSubmission standards', () => {
  it('carries the picked standards beside the callable input, not inside it', () => {
    const sub = buildWritingAssignSubmission({ ...base, standards: [tag] });
    expect(sub.standards).toEqual([tag]);
    expect(sub.input).not.toHaveProperty('standards');
  });

  it('leaves the key off when nothing is picked', () => {
    expect(buildWritingAssignSubmission(base)).not.toHaveProperty('standards');
    expect(
      buildWritingAssignSubmission({ ...base, standards: [] })
    ).not.toHaveProperty('standards');
  });
});
