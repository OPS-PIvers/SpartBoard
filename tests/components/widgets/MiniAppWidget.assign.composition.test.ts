import { describe, it, expect } from 'vitest';
import {
  buildSetAssignmentTargetsPayload,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';

describe('MiniAppWidget.handleConfirmAssign — M17 individual-assignment targeting', () => {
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
});
