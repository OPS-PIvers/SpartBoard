import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted((): { auth: { currentUser: unknown } } => ({
  auth: { currentUser: null },
}));
vi.mock('@/config/firebase', () => ({ db: {}, auth: h.auth }));

import type {
  ActivityWallAssignment,
  ActivityWallLibraryEntry,
  ClassRoster,
} from '@/types';
import {
  classWallSession,
  classWallSessionDoc,
  classWallsOf,
  clearingWallModes,
  planWallAssign,
} from './activityWallAssign';

const entry = {
  id: 'wall-1',
  title: 'Exit ticket',
  prompt: 'What did you learn?',
  mode: 'text',
  moderationEnabled: false,
  identificationMode: 'name',
  classIds: ['old-class'],
  rosterIds: ['old-roster'],
  createdAt: 1,
  updatedAt: 1,
} as unknown as ActivityWallLibraryEntry;

const roster = (id: string, name: string, classId: string) =>
  ({
    id,
    name,
    classlinkClassId: classId,
    students: [],
  }) as unknown as ClassRoster;

const ids = () => {
  let n = 0;
  return () => `a${++n}`;
};

describe('classWallSessionDoc', () => {
  it('leaves an Orono wall as it is and stamps and qualifies one outside it', async () => {
    const [assignment] = planWallAssign({
      uid: 't',
      entry,
      mode: 'per-class',
      picked: [roster('r1', 'Period 1', 'c1')],
      existing: [],
      now: 100,
      newId: ids(),
    }).assignments;
    const signIn = (email: string, orgId: string) => {
      h.auth.currentUser = {
        email,
        getIdTokenResult: () => Promise.resolve({ claims: { orgId } }),
      };
    };
    const plain = classWallSession(entry, 't', assignment);
    signIn('t@orono.k12.mn.us', 'orono');
    const orono = await classWallSessionDoc(entry, 't', assignment);
    expect({ ...orono, updatedAt: 0 }).toEqual({
      ...clearingWallModes(plain),
      updatedAt: 0,
    });
    expect(orono).not.toHaveProperty('orgId');
    signIn('t@lakev.k12.mn.us', 'lakev');
    expect(await classWallSessionDoc(entry, 't', assignment)).toMatchObject({
      orgId: 'lakev',
      classIds: ['lakev:c1'],
    });
    h.auth.currentUser = null;
  });
});

describe('planWallAssign', () => {
  it('makes one wall per class, each with its own session', () => {
    const plan = planWallAssign({
      uid: 't',
      entry,
      mode: 'per-class',
      picked: [roster('r1', 'Period 1', 'c1'), roster('r2', 'Period 2', 'c2')],
      existing: [],
      now: 100,
      newId: ids(),
    });
    expect(plan.entry).toBeNull();
    expect(plan.assignments.map((a) => a.sessionId)).toEqual([
      't_wall-1__a1',
      't_wall-1__a2',
    ]);
    expect(plan.assignments.map((a) => a.className)).toEqual([
      'Period 1',
      'Period 2',
    ]);
    expect(plan.assignments.map((a) => a.rosterIds)).toEqual([['r1'], ['r2']]);
    expect(plan.assignments.map((a) => a.createdAt)).toEqual([100, 101]);
  });

  it('shares one wall and keeps classes from a shared assignment still open', () => {
    const open = {
      id: 'old',
      activityId: 'wall-1',
      wallMode: 'shared',
      status: 'active',
      rosterIds: ['r0'],
      classIds: ['c0'],
    } as unknown as ActivityWallAssignment;
    const plan = planWallAssign({
      uid: 't',
      entry,
      mode: 'shared',
      picked: [roster('r1', 'Period 1', 'c1')],
      existing: [open],
      now: 100,
      newId: ids(),
    });
    expect(plan.assignments).toHaveLength(1);
    expect(plan.assignments[0].sessionId).toBe('t_wall-1');
    expect(plan.assignments[0].rosterIds).toEqual(['r1']);
    expect(plan.entry?.rosterIds).toEqual(['r0', 'r1']);
    expect(plan.entry?.acceptingResponses).toBe(true);
  });

  it('drops classes from a closed shared assignment', () => {
    const closed = {
      id: 'old',
      activityId: 'wall-1',
      wallMode: 'shared',
      status: 'inactive',
      rosterIds: ['r0'],
      classIds: ['c0'],
    } as unknown as ActivityWallAssignment;
    const plan = planWallAssign({
      uid: 't',
      entry,
      mode: 'shared',
      picked: [roster('r1', 'Period 1', 'c1')],
      existing: [closed],
      now: 100,
      newId: ids(),
    });
    expect(plan.entry?.rosterIds).toEqual(['r1']);
  });
});

describe('classWallSession', () => {
  it('mirrors the wall for one class and follows its open state', () => {
    const a = {
      id: 'a1',
      activityId: 'wall-1',
      wallMode: 'per-class',
      sessionId: 't_wall-1__a1',
      status: 'inactive',
      rosterIds: ['r1'],
      classIds: ['c1'],
      createdAt: 5,
    } as unknown as ActivityWallAssignment;
    const s = classWallSession(entry, 't', a);
    expect(s.id).toBe('t_wall-1__a1');
    expect(s.acceptingResponses).toBe(false);
    expect(s.rosterIds).toEqual(['r1']);
  });

  it('lists only per-class walls, oldest first', () => {
    const rows = [
      { id: 'b', activityId: 'wall-1', wallMode: 'per-class', createdAt: 2 },
      { id: 's', activityId: 'wall-1', wallMode: 'shared', createdAt: 0 },
      { id: 'a', activityId: 'wall-1', wallMode: 'per-class', createdAt: 1 },
      { id: 'x', activityId: 'wall-2', wallMode: 'per-class', createdAt: 0 },
    ] as unknown as ActivityWallAssignment[];
    expect(classWallsOf(rows, 'wall-1').map((a) => a.id)).toEqual(['a', 'b']);
  });
});
