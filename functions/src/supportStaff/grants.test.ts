import { describe, expect, it } from 'vitest';
import { liveGrant } from './grants';
import { schoolYearOf } from './shared.gen';

const NOW = Date.UTC(2026, 10, 30);
const grant = {
  staffEmail: 'pat@x.org',
  teacherUid: 't1',
  rosterId: 'r1',
  classlinkClassId: 'c1',
  studentSourcedId: 's1',
  route: 'teacher',
  approval: 'approved',
  caseloadId: null,
  addedByEmail: 't@x.org',
  addedAt: NOW,
  schoolYear: schoolYearOf(NOW),
};

describe('liveGrant', () => {
  it('accepts an approved grant from this school year', () => {
    expect(liveGrant(grant, NOW)).toEqual(grant);
  });

  it('refuses pending, declined, last year and malformed grants', () => {
    expect(liveGrant({ ...grant, approval: 'pending' }, NOW)).toBeNull();
    expect(liveGrant({ ...grant, approval: 'declined' }, NOW)).toBeNull();
    expect(liveGrant({ ...grant, schoolYear: '2025-26' }, NOW)).toBeNull();
    expect(liveGrant({ ...grant, studentSourcedId: '' }, NOW)).toBeNull();
    expect(liveGrant(null, NOW)).toBeNull();
  });
});
