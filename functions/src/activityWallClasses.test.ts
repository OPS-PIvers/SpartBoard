import { describe, expect, it } from 'vitest';
import {
  dropRefusedClassTargets,
  sessionClassTargets,
  type RefuseAddedClassTargets,
} from './activityWallClasses';

const ownerList =
  (ids: string[]): RefuseAddedClassTargets =>
  (next, previous) =>
    Promise.resolve(
      next.filter((id) => !previous.includes(id) && !ids.includes(id))
    );

describe('sessionClassTargets', () => {
  it('reads classIds then the legacy classId', () => {
    expect(sessionClassTargets({ classIds: ['a', 'b'], classId: 'c' })).toEqual(
      ['a', 'b', 'c']
    );
    expect(sessionClassTargets({ classId: '' })).toEqual([]);
    expect(sessionClassTargets(undefined)).toEqual([]);
  });
});

describe('dropRefusedClassTargets', () => {
  it('removes added ids missing from the owner list and keeps ids already on the session', async () => {
    const patch: Record<string, unknown> = {
      classIds: ['a', 'member', 'forged'],
    };
    const refused = await dropRefusedClassTargets(
      patch,
      { classIds: ['a', 'member'] },
      ownerList(['a'])
    );
    expect(refused).toEqual(['forged']);
    expect(patch.classIds).toEqual(['a', 'member']);
  });

  it('keeps vetted ids even when the owner does not teach them', async () => {
    const patch: Record<string, unknown> = { classIds: ['a', 'colleague'] };
    await dropRefusedClassTargets(
      patch,
      { classIds: ['a'] },
      ownerList(['a']),
      ['colleague']
    );
    expect(patch.classIds).toEqual(['a', 'colleague']);
  });

  it('drops a refused legacy classId and leaves an untouched patch alone', async () => {
    const patch: Record<string, unknown> = { classId: 'forged', title: 'x' };
    await dropRefusedClassTargets(patch, { classIds: ['a'] }, ownerList(['a']));
    expect(patch).toEqual({ title: 'x' });
    const clean: Record<string, unknown> = { classIds: ['a'], classId: 'a' };
    expect(
      await dropRefusedClassTargets(clean, undefined, ownerList(['a']))
    ).toEqual([]);
    expect(clean).toEqual({ classIds: ['a'], classId: 'a' });
  });
});
