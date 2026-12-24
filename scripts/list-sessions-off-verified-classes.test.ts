import { describe, expect, it } from 'vitest';
import {
  classTargets,
  findOffList,
  offListIds,
  parseArgs,
  SESSION_COLLECTIONS,
  sessionOwner,
  verifiedIdSet,
} from './list-sessions-off-verified-classes.mjs';

describe('SESSION_COLLECTIONS', () => {
  it('covers every session kind whose class targets are checked', () => {
    expect(SESSION_COLLECTIONS).toEqual([
      'quiz_sessions',
      'video_activity_sessions',
      'mini_app_sessions',
      'guided_learning_sessions',
      'activity_wall_sessions',
      'flashcard_sessions',
      'writing_assignment_sessions',
    ]);
  });
});

describe('classTargets', () => {
  it('joins classIds with a non-empty legacy classId, once each', () => {
    expect(classTargets({ classIds: ['a', 'b'], classId: 'a' })).toEqual([
      'a',
      'b',
    ]);
    expect(classTargets({ classId: 'c' })).toEqual(['c']);
    expect(classTargets({ classIds: ['', 3, 'd'], classId: '' })).toEqual([
      'd',
    ]);
    expect(classTargets({})).toEqual([]);
    expect(classTargets(undefined)).toEqual([]);
  });
});

describe('sessionOwner', () => {
  it('reads teacherUid, falling back to the Activity Wall id prefix', () => {
    expect(sessionOwner('quiz_sessions', 's1', { teacherUid: 't1' })).toBe(
      't1'
    );
    expect(sessionOwner('quiz_sessions', 't1_x', {})).toBeNull();
    expect(sessionOwner('activity_wall_sessions', 't2_act', {})).toBe('t2');
  });
});

describe('offListIds', () => {
  const list = new Set(['c1', 'raw9']);

  it('returns targets the list lacks', () => {
    expect(offListIds(['c1', 'c2'], list, undefined)).toEqual(['c2']);
    expect(offListIds(['c1'], list, 'orono')).toEqual([]);
  });

  it('treats every target as off when the owner has no list', () => {
    expect(offListIds(['c1', 'c2'], null, undefined)).toEqual(['c1', 'c2']);
  });

  it("matches a district-qualified id to its raw id for that session's district only", () => {
    expect(offListIds(['d2:raw9'], list, 'd2')).toEqual([]);
    expect(offListIds(['d2:raw9'], list, 'd3')).toEqual(['d2:raw9']);
    expect(offListIds(['orono:raw9'], list, 'orono')).toEqual(['orono:raw9']);
  });
});

describe('verifiedIdSet', () => {
  it('is null for a missing doc and keeps only string ids', () => {
    expect(verifiedIdSet(null)).toBeNull();
    expect([...(verifiedIdSet({ ids: ['a', 2, 'b'] }) ?? [])]).toEqual([
      'a',
      'b',
    ]);
    expect(verifiedIdSet({})?.size).toBe(0);
  });
});

describe('findOffList', () => {
  it('lists only sessions with a target off the owner list, and says when there is no list', () => {
    const lists = new Map([
      ['t1', new Set(['c1'])],
      ['t2', null],
    ]);
    const found = findOffList(
      [
        {
          collection: 'quiz_sessions',
          id: 'ok',
          owner: 't1',
          data: { classIds: ['c1'] },
        },
        {
          collection: 'quiz_sessions',
          id: 'off',
          owner: 't1',
          data: { classIds: ['c1', 'c9'], status: 'active' },
        },
        {
          collection: 'flashcard_sessions',
          id: 'none',
          owner: 't2',
          data: { classId: 'c5' },
        },
        {
          collection: 'mini_app_sessions',
          id: 'untargeted',
          owner: 't2',
          data: {},
        },
        {
          collection: 'mini_app_sessions',
          id: 'ownerless',
          owner: null,
          data: { classIds: ['c1'] },
        },
      ],
      lists
    );
    expect(found).toEqual([
      {
        collection: 'quiz_sessions',
        id: 'off',
        owner: 't1',
        status: 'active',
        noList: false,
        missing: ['c9'],
      },
      {
        collection: 'flashcard_sessions',
        id: 'none',
        owner: 't2',
        status: null,
        noList: true,
        missing: ['c5'],
      },
      {
        collection: 'mini_app_sessions',
        id: 'ownerless',
        owner: null,
        status: null,
        noList: true,
        missing: ['c1'],
      },
    ]);
  });
});

describe('parseArgs', () => {
  it('maps project names and has no write flag', () => {
    expect(parseArgs(['--project', 'prod'])).toEqual({
      project: 'spartboard',
      help: false,
    });
    expect(parseArgs(['--project', 'dev', '--apply'])).toEqual({
      project: 'spartboard-dev',
      help: false,
    });
    expect(parseArgs(['-h']).help).toBe(true);
  });
});
