import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CALLABLE_CHECKED = ['writing_assignment_sessions'];

function rulesGatedCollections(): string[] {
  const rules = readFileSync(join(ROOT, 'firestore.rules'), 'utf8');
  const gated = new Set<string>();
  let current: string | null = null;
  for (const line of rules.split('\n')) {
    const top = /^ {4}match \/([A-Za-z_]+)\/\{/.exec(line);
    if (top) current = top[1];
    if (current && /\b(classTargetsWriteOk|newTeacherTargetsOk)\(/.test(line)) {
      gated.add(current);
    }
  }
  return [...gated];
}

describe('SESSION_COLLECTIONS', () => {
  it('covers every collection the rules gate on class targets, plus the callable-checked ones', () => {
    const gated = rulesGatedCollections();
    expect(gated).toContain('quiz_sessions');
    expect(gated).toContain('project_runs');
    expect([...SESSION_COLLECTIONS].sort()).toEqual(
      [...new Set([...gated, ...CALLABLE_CHECKED])].sort()
    );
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
    expect(offListIds(['c1', 'c2'], list, undefined)).toEqual({
      off: ['c2'],
      prefixOnly: [],
    });
    expect(offListIds(['c1'], list, 'orono')).toEqual({
      off: [],
      prefixOnly: [],
    });
  });

  it('treats every target as off when the owner has no list', () => {
    expect(offListIds(['c1', 'c2'], null, undefined)).toEqual({
      off: ['c1', 'c2'],
      prefixOnly: [],
    });
  });

  it("reports a district-qualified id whose raw id alone is listed as prefix only, for that session's district", () => {
    expect(offListIds(['d2:raw9'], list, 'd2')).toEqual({
      off: [],
      prefixOnly: ['d2:raw9'],
    });
    expect(offListIds(['d2:raw9'], list, 'd3')).toEqual({
      off: ['d2:raw9'],
      prefixOnly: [],
    });
    expect(offListIds(['orono:raw9'], list, 'orono')).toEqual({
      off: ['orono:raw9'],
      prefixOnly: [],
    });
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
        {
          collection: 'project_runs',
          id: 't1_prefixed',
          owner: 't1',
          data: { classIds: ['d2:c1'], orgId: 'd2' },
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
        prefixOnly: [],
      },
      {
        collection: 'flashcard_sessions',
        id: 'none',
        owner: 't2',
        status: null,
        noList: true,
        missing: ['c5'],
        prefixOnly: [],
      },
      {
        collection: 'mini_app_sessions',
        id: 'ownerless',
        owner: null,
        status: null,
        noList: true,
        missing: ['c1'],
        prefixOnly: [],
      },
      {
        collection: 'project_runs',
        id: 't1_prefixed',
        owner: 't1',
        status: null,
        noList: false,
        missing: [],
        prefixOnly: ['d2:c1'],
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
