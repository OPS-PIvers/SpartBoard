import { describe, expect, it, vi } from 'vitest';
import type { DocumentReference, WriteBatch } from 'firebase/firestore';
import type { ClassRoster, PeriodAccess } from '@/types';
import {
  canEditAssignmentClasses,
  externalClassIds,
  planAssignmentClassEdit,
  previousRosterIdsFor,
  stageAssignmentClassEdit,
} from './assignmentClassEdit';

const roster = (id: string, classlinkClassId?: string): ClassRoster =>
  ({
    id,
    name: `Period ${id}`,
    students: [],
    ...(classlinkClassId ? { classlinkClassId } : {}),
  }) as unknown as ClassRoster;

const rosters = [roster('1', 'cl.1'), roster('2', 'cl-2'), roster('3')];

const row = (rosterId: string, label: string): PeriodAccess => ({
  state: 'open',
  openAt: 100,
  closeAt: 200,
  bellPeriodId: null,
  verified: true,
  label,
  rosterId,
});

describe('planAssignmentClassEdit', () => {
  it('derives the session targets from the checked classes', () => {
    expect(planAssignmentClassEdit({ rosters, rosterIds: ['1', '3'] })).toEqual(
      {
        rosterIds: ['1', '3'],
        classIds: ['cl.1'],
        periodNames: ['Period 1', 'Period 3'],
        classPeriodByClassId: { 'cl.1': 'Period 1' },
        removedRosterNames: [],
        removedClassIds: [],
      }
    );
  });

  it('names the classes the edit takes off', () => {
    expect(
      planAssignmentClassEdit({
        rosters,
        rosterIds: ['1'],
        previousRosterIds: ['1', '2', '3'],
      }).removedRosterNames
    ).toEqual(['Period 2', 'Period 3']);
  });

  it('names the class ids and keys of the unchecked classes only', () => {
    expect(
      planAssignmentClassEdit({
        rosters,
        rosterIds: ['1'],
        previousRosterIds: ['1', '2', '3'],
      }).removedClassIds
    ).toEqual(['cl-2', 'roster:2', 'roster:3']);
  });

  it('adds a row on the shared window and removes unchecked rows on a per-period session', () => {
    const edit = planAssignmentClassEdit({
      rosters,
      rosterIds: ['2', '3'],
      accessMode: 'assignment',
      periodAccess: {
        'cl.1': row('1', 'Period 1'),
        'cl-2': row('2', 'Period 2'),
      },
    });
    expect(edit.periodAccessRows).toEqual({
      'cl.1': null,
      'roster:3': expect.objectContaining({
        state: 'open',
        openAt: 100,
        closeAt: 200,
        rosterId: '3',
      }) as unknown,
    });
  });

  it('starts an added class closed on a Manual session', () => {
    const edit = planAssignmentClassEdit({
      rosters,
      rosterIds: ['1', '2'],
      accessMode: 'assessment',
      periodAccess: { 'cl.1': row('1', 'Period 1') },
    });
    expect(edit.periodAccessRows?.['cl-2']).toMatchObject({
      state: 'closed',
      openAt: null,
    });
  });
});

describe('previousRosterIdsFor', () => {
  it('uses rosterIds when present, even empty', () => {
    expect(previousRosterIdsFor({ rosterIds: [] }, rosters)).toEqual([]);
    expect(previousRosterIdsFor({ rosterIds: ['2'] }, rosters)).toEqual(['2']);
  });

  it('falls back to the legacy period names', () => {
    expect(
      previousRosterIdsFor({ periodNames: ['Period 1', 'Period 3'] }, rosters)
    ).toEqual(['1', '3']);
    expect(previousRosterIdsFor({ periodName: 'Period 2' }, rosters)).toEqual([
      '2',
    ]);
  });
});

describe('stageAssignmentClassEdit', () => {
  it('records only the unchecked classes, not a stale one, on the session', () => {
    const update = vi.fn();
    const batch = { update } as unknown as WriteBatch;
    stageAssignmentClassEdit(batch, {
      assignmentRef: 'a' as unknown as DocumentReference,
      sessionRef: 's' as unknown as DocumentReference,
      edit: planAssignmentClassEdit({
        rosters,
        rosterIds: ['1'],
        previousRosterIds: ['1', '2', '3'],
      }),
      now: 1,
      sessionFields: [],
      currentSession: {
        classIds: ['cl.1', 'cl-2', 'cl-9', 'classroom:c1'],
        classPeriodByClassId: { 'cl-2': 'Period 2', 'cl-9': 'Period 9' },
      },
      keepClassIds: ['classroom:c1'],
    });
    const sessionCall = update.mock.calls.find(([ref]) => ref === 's');
    expect(sessionCall?.[1]).toMatchObject({
      classIds: ['cl.1', 'classroom:c1'],
      removedClasses: {
        classIds: ['cl-2'],
        periodNames: ['Period 2', 'Period 3'],
      },
    });
  });
  it('records an unchecked class of a district-qualified session', () => {
    const update = vi.fn();
    const batch = { update } as unknown as WriteBatch;
    const edit = planAssignmentClassEdit({
      rosters,
      rosterIds: ['1'],
      previousRosterIds: ['1', '2'],
      orgId: 'lakeview',
    });
    expect(edit.issuerOrgId).toBe('lakeview');
    stageAssignmentClassEdit(batch, {
      assignmentRef: 'a' as unknown as DocumentReference,
      sessionRef: 's' as unknown as DocumentReference,
      edit,
      now: 1,
      sessionFields: [],
      currentSession: {
        classIds: ['lakeview:cl.1', 'lakeview:cl-2'],
        classPeriodByClassId: { 'lakeview:cl-2': 'Period 2' },
      },
    });
    const sessionCall = update.mock.calls.find(([ref]) => ref === 's');
    expect(sessionCall?.[1]).toMatchObject({
      removedClasses: { classIds: ['lakeview:cl-2'] },
    });
  });
});

describe('externalClassIds', () => {
  it('keeps only Classroom and Schoology ids', () => {
    expect(
      externalClassIds(['cl-1', 'classroom:c1', 'schoology:s2', 3, 't-1'])
    ).toEqual(['classroom:c1', 'schoology:s2']);
  });
});

describe('canEditAssignmentClasses', () => {
  it('skips individually targeted assignments', () => {
    expect(canEditAssignmentClasses({})).toBe(true);
    expect(canEditAssignmentClasses({ targetMode: 'students' })).toBe(false);
    expect(canEditAssignmentClasses({ targetGroupIds: ['g1'] })).toBe(false);
    expect(canEditAssignmentClasses({ overridesBySourcedId: { s1: {} } })).toBe(
      false
    );
  });
});
