import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { hasSupportStaffCaseload, liveGrant } from './grants';
import { schoolYearOf } from '../shared/supportStaff';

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

type Row = Record<string, unknown>;
const fakeDb = (cols: Record<string, Row[]>) =>
  ({
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => ({
        get: () =>
          Promise.resolve({
            docs: (cols[name] ?? [])
              .filter((r) => r[field] === value)
              .map((r) => ({ data: () => r, get: (k: string) => r[k] })),
          }),
      }),
    }),
  }) as unknown as Firestore;

describe('hasSupportStaffCaseload', () => {
  const entry = {
    staffEmail: 'pat@x.org',
    studentSourcedId: 's1',
    buildingId: null,
    addedByEmail: 'a@x.org',
    addedAt: NOW,
    schoolYear: schoolYearOf(NOW),
  };

  it('is true for a live grant, matching the email in any case', async () => {
    const db = fakeDb({ support_staff_grants: [grant] });
    expect(await hasSupportStaffCaseload(db, ' Pat@X.org ', NOW)).toBe(true);
  });

  it('is true for an admin by-student entry with no grants yet', async () => {
    const db = fakeDb({ support_staff_caseload: [entry] });
    expect(await hasSupportStaffCaseload(db, 'pat@x.org', NOW)).toBe(true);
  });

  it('is false for nobody, other staff, pending grants and last year', async () => {
    expect(await hasSupportStaffCaseload(fakeDb({}), 'pat@x.org', NOW)).toBe(
      false
    );
    const db = fakeDb({
      support_staff_grants: [
        { ...grant, staffEmail: 'kim@x.org' },
        { ...grant, approval: 'pending' },
        { ...grant, schoolYear: '2025-26' },
      ],
      support_staff_caseload: [{ ...entry, schoolYear: '2025-26' }],
    });
    expect(await hasSupportStaffCaseload(db, 'pat@x.org', NOW)).toBe(false);
  });
});
