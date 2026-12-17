import { describe, expect, it } from 'vitest';
import {
  assignmentReaches,
  completePart,
  readAssignment,
  readModule,
  readProgress,
  type PlModule,
} from './plProgressLogic';

const module: PlModule = {
  status: 'published',
  catalog: true,
  version: 2,
  parts: [
    { id: 'read', kind: 'link', requirement: { kind: 'view' } },
    { id: 'think', kind: 'reflection', requirement: { kind: 'none' } },
    { id: 'quiz', kind: 'quiz', requirement: { kind: 'score' } },
  ],
};
const input = (partId: string, text = '') => ({
  moduleId: 'm1',
  partId,
  text,
  assignmentId: null,
});

describe('completePart', () => {
  it('records a viewed link and starts the module', () => {
    const next = completePart(module, null, input('read'), 100);
    expect(next).toEqual({
      moduleId: 'm1',
      moduleVersion: 2,
      assignmentId: null,
      state: 'in-progress',
      parts: { read: { at: 100 } },
      startedAt: 100,
      updatedAt: 100,
      completedAt: null,
    });
  });

  it('keeps a Part behind an unmet requirement locked', () => {
    expect(completePart(module, null, input('think', 'Notes'), 100)).toBe(
      'locked'
    );
  });

  it('needs reflection text and keeps it', () => {
    const started = completePart(module, null, input('read'), 100);
    if (typeof started === 'string') throw new Error(started);
    expect(completePart(module, started, input('think', '   '), 200)).toBe(
      'text-required'
    );
    const next = completePart(module, started, input('think', ' Notes '), 200);
    expect(next).toMatchObject({
      parts: { read: { at: 100 }, think: { at: 200, text: 'Notes' } },
      startedAt: 100,
    });
  });

  it('refuses activity Parts, drafts, unknown Parts and finished modules', () => {
    expect(completePart(module, null, input('quiz'), 1)).toBe('not-self-serve');
    const linkOnly: PlModule = {
      ...module,
      parts: [module.parts[2], module.parts[0]],
    };
    expect(completePart(linkOnly, null, input('quiz'), 1)).toBe(
      'not-self-serve'
    );
    expect(
      completePart({ ...module, status: 'draft' }, null, input('read'), 1)
    ).toBe('not-available');
    expect(completePart(module, null, input('gone'), 1)).toBe('not-found');
  });

  it('completes the module once every Part is done', () => {
    const short: PlModule = { ...module, parts: module.parts.slice(0, 2) };
    const a = completePart(short, null, input('read'), 1);
    if (typeof a === 'string') throw new Error(a);
    const b = completePart(short, a, input('think', 'Done'), 5);
    expect(b).toMatchObject({ state: 'completed', completedAt: 5 });
    if (typeof b === 'string') throw new Error(b);
    expect(completePart(short, b, input('read'), 9)).toBe('already-completed');
  });
});

describe('assignmentReaches', () => {
  const me = {
    email: 'pat@orono.k12.mn.us',
    positionId: 'para',
    buildingIds: ['middle'],
  };
  const base = { moduleId: 'm1', positionIds: [], buildingIds: [], emails: [] };

  it('reaches people by name, position and building', () => {
    expect(assignmentReaches({ ...base, emails: [me.email] }, me)).toBe(true);
    expect(assignmentReaches({ ...base, positionIds: ['para'] }, me)).toBe(
      true
    );
    expect(assignmentReaches({ ...base, buildingIds: ['middle'] }, me)).toBe(
      true
    );
    expect(
      assignmentReaches(
        { ...base, positionIds: ['para'], buildingIds: ['high'] },
        me
      )
    ).toBe(false);
    expect(assignmentReaches({ ...base, positionIds: ['teacher'] }, me)).toBe(
      false
    );
  });

  it('reaches nobody when it names no one', () => {
    expect(assignmentReaches(base, me)).toBe(false);
  });
});

describe('readers', () => {
  it('drop malformed data', () => {
    expect(readModule(null)).toBeNull();
    expect(
      readModule({ parts: [{ id: 1 }, { id: 'a', kind: 'link' }] })
    ).toEqual({
      status: 'draft',
      catalog: false,
      version: 1,
      parts: [{ id: 'a', kind: 'link', requirement: { kind: 'none' } }],
    });
    expect(readAssignment({ positionIds: [] })).toBeNull();
    expect(
      readAssignment({ moduleId: 'm', emails: ['A@orono.k12.mn.us', 3] })
    ).toEqual({
      moduleId: 'm',
      positionIds: [],
      buildingIds: [],
      emails: ['a@orono.k12.mn.us'],
    });
    expect(
      readProgress({ moduleId: 'm', parts: { a: { at: 'x' }, b: { at: 2 } } })
    ).toMatchObject({ parts: { b: { at: 2 } }, state: 'in-progress' });
  });
});
