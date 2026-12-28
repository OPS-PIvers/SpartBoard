import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted((): { auth: { currentUser: unknown } } => ({
  auth: { currentUser: null },
}));
vi.mock('@/config/firebase', () => ({ auth: h.auth }));

import {
  carriesClassIds,
  classIssuerOrg,
  qualifySessionClasses,
  withIssuedClassIds,
} from './sessionClassIds';
import { issuedClassEdit } from './assignmentClassEdit';
import { CLASS_NOT_TAUGHT_MESSAGE } from './verifiedClassesRefresh';

const teacher = (email: string, ...claims: Record<string, unknown>[]) => {
  const getIdTokenResult = vi.fn((refresh: boolean) =>
    Promise.resolve({
      claims: claims[refresh ? claims.length - 1 : 0] ?? {},
    })
  );
  h.auth.currentUser = { email, getIdTokenResult };
  return getIdTokenResult;
};
const asOrono = () => teacher('t@orono.k12.mn.us', { orgId: 'orono' });
const asLakeview = () => teacher('t@lakev.k12.mn.us', { orgId: 'lakev' });

class Sentinel {
  readonly kind = 'deleteField';
}

const session = () => ({
  teacherUid: 't1',
  classIds: ['cl-1', 'schoology:9', 'classroom:7', 'local:3'],
  classId: 'cl-1',
  classPeriodByClassId: { 'cl-1': 'Period 1', 'schoology:9': 'Period 2' },
  dueAtByClassId: { 'cl-1': 5 },
  periodAccess: { 'cl-1': { state: 'open' }, 'roster:3': { state: 'closed' } },
});

beforeEach(() => {
  h.auth.currentUser = null;
});

describe('withIssuedClassIds', () => {
  it('returns the very same Orono session without reading the token', async () => {
    const readToken = asOrono();
    const doc = session();
    const before = JSON.stringify(doc);
    expect(await withIssuedClassIds(doc)).toBe(doc);
    expect(JSON.stringify(doc)).toBe(before);
    expect(readToken).not.toHaveBeenCalled();
  });

  it('qualifies every ClassLink id and key outside Orono', async () => {
    asLakeview();
    expect(await withIssuedClassIds(session())).toEqual({
      teacherUid: 't1',
      classIds: ['lakev:cl-1', 'schoology:9', 'classroom:7', 'local:3'],
      classId: 'lakev:cl-1',
      classPeriodByClassId: {
        'lakev:cl-1': 'Period 1',
        'schoology:9': 'Period 2',
      },
      dueAtByClassId: { 'lakev:cl-1': 5 },
      periodAccess: {
        'lakev:cl-1': { state: 'open' },
        'roster:3': { state: 'closed' },
      },
    });
  });

  it('is stable when a session is written again', async () => {
    asLakeview();
    const once = await withIssuedClassIds(session());
    expect(await withIssuedClassIds(once)).toEqual(once);
  });

  it('leaves a field sentinel as the same object', async () => {
    asLakeview();
    const dueAtByClassId = new Sentinel();
    const out = await withIssuedClassIds({ classIds: ['a'], dueAtByClassId });
    expect(out.dueAtByClassId).toBe(dueAtByClassId);
  });

  it('refuses a class id when the district is unknown, and writes a session with none', async () => {
    teacher('t@elsewhere.org', {}, {});
    await expect(withIssuedClassIds({ classIds: ['a'] })).rejects.toThrow(
      CLASS_NOT_TAUGHT_MESSAGE
    );
    const noIds = { classIds: ['schoology:9'], classId: '' };
    expect(await withIssuedClassIds(noIds)).toBe(noIds);
  });
});

describe('classIssuerOrg', () => {
  it('refreshes a token that has no district yet', async () => {
    const readToken = teacher('t@lakev.k12.mn.us', {}, { orgId: 'lakev' });
    expect(await classIssuerOrg()).toBe('lakev');
    expect(readToken.mock.calls).toEqual([[false], [true]]);
  });
});

describe('qualifySessionClasses', () => {
  it('refuses an empty district', () => {
    expect(() => qualifySessionClasses({ classIds: ['a'] }, '')).toThrow();
  });

  it('qualifies the class ids listed for each student', () => {
    expect(
      qualifySessionClasses({ memberClassIds: { s1: ['a'], s2: [] } }, 'lakev')
    ).toEqual({ memberClassIds: { s1: ['lakev:a'], s2: [] } });
  });
});

describe('carriesClassIds', () => {
  it('is true only for ids a district issues', () => {
    expect(carriesClassIds({ classIds: ['schoology:1', 'local:2'] })).toBe(
      false
    );
    expect(carriesClassIds({ dueAtByClassId: { a: 1 } })).toBe(true);
    expect(carriesClassIds({ memberClassIds: { s: ['a'] } })).toBe(true);
  });
});

describe('issuedClassEdit', () => {
  const edit = {
    classIds: ['cl-1', 'cl-2'],
    rosterIds: ['1', '2'],
    periodNames: ['Period 1', 'Period 2'],
    classPeriodByClassId: { 'cl-1': 'Period 1' },
    periodAccessRows: { 'cl-1': null, 'cl-2': null },
  };

  it('returns the very same Orono edit', async () => {
    asOrono();
    expect(await issuedClassEdit(edit, { classIds: ['cl-1'] })).toBe(edit);
  });

  it('qualifies outside Orono and keeps the row keys the session already has', async () => {
    asLakeview();
    expect(
      await issuedClassEdit(edit, {
        classIds: ['cl-1'],
        periodAccess: { 'cl-1': { state: 'open' } },
      })
    ).toEqual({
      classIds: ['lakev:cl-1', 'lakev:cl-2'],
      rosterIds: ['1', '2'],
      periodNames: ['Period 1', 'Period 2'],
      classPeriodByClassId: { 'lakev:cl-1': 'Period 1' },
      periodAccessRows: { 'cl-1': null, 'lakev:cl-2': null },
      issuerOrgId: 'lakev',
    });
  });
});
