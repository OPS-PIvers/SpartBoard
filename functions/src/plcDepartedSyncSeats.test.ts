import { describe, expect, it } from 'vitest';
import { makeStubFirestore } from './testing/stubFirestore';
import {
  departedMemberUids,
  revokeDepartedSyncSeats,
} from './plcDepartedSyncSeats';

type Db = Parameters<typeof revokeDepartedSyncSeats>[0];

const seat = { joinedAt: 1 };

function seed() {
  return makeStubFirestore({
    'plcs/p1': { memberUids: ['lead'] },
    'plcs/p1/quizzes/h1': { syncGroupId: 'g1', sharedBy: 'lead' },
    'plcs/p1/quizzes/h2': { syncGroupId: 'g2', sharedBy: 'leaver' },
    'plcs/p1/assignments/h3': { syncGroupId: 'g3', sharedBy: 'lead' },
    'plcs/p1/video_activities/v1': { syncGroupId: 'vg1', sharedBy: 'lead' },
    'synced_quizzes/g1': { participants: { lead: seat, leaver: seat } },
    'synced_quizzes/g2': { participants: { lead: seat, leaver: seat } },
    'synced_quizzes/g3': { participants: { lead: seat, leaver: seat } },
    'synced_video_activities/vg1': {
      participants: { lead: seat, leaver: seat },
    },
  });
}

const participantsOf = (
  s: ReturnType<typeof makeStubFirestore>,
  path: string
): string[] =>
  Object.keys((s.get(path)?.participants as Record<string, unknown>) ?? {});

describe('departedMemberUids', () => {
  it('lists uids dropped from memberUids', () => {
    expect(
      departedMemberUids(
        { memberUids: ['a', 'b', 'c'] },
        { memberUids: ['a', 'c'] }
      )
    ).toEqual(['b']);
  });

  it('ignores a create or a delete of the root', () => {
    expect(departedMemberUids(undefined, { memberUids: ['a'] })).toEqual([]);
    expect(departedMemberUids({ memberUids: ['a'] }, undefined)).toEqual([]);
  });
});

describe('revokeDepartedSyncSeats', () => {
  it("ends the leaver's seat on the team's quizzes, assignments and videos", async () => {
    const s = seed();
    const removed = await revokeDepartedSyncSeats(
      s.db as unknown as Db,
      'p1',
      ['leaver'],
      5
    );
    expect(removed).toBe(3);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
    expect(participantsOf(s, 'synced_quizzes/g3')).toEqual(['lead']);
    expect(participantsOf(s, 'synced_video_activities/vg1')).toEqual(['lead']);
    expect(s.get('synced_quizzes/g1')?.updatedAt).toBe(5);
  });

  it('keeps the seat on content the leaver shared in this PLC', async () => {
    const s = seed();
    await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', ['leaver']);
    expect(participantsOf(s, 'synced_quizzes/g2')).toEqual(['lead', 'leaver']);
  });

  it('keeps a seat the leaver still holds through another PLC', async () => {
    const s = seed();
    s.store.set('plcs/p2', { memberUids: ['leaver'] });
    s.store.set('plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'other' });
    await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', ['leaver']);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead', 'leaver']);
    expect(participantsOf(s, 'synced_quizzes/g3')).toEqual(['lead']);
  });

  it('keeps a seat on a group the leaver shared in another PLC', async () => {
    const s = seed();
    s.store.set('plcs/p2', { memberUids: [] });
    s.store.set('plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'leaver' });
    await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', ['leaver']);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead', 'leaver']);
  });

  it('ignores an unshared header in another PLC', async () => {
    const s = seed();
    s.store.set('plcs/p2', { memberUids: ['leaver'] });
    s.store.set('plcs/p2/quizzes/x', {
      syncGroupId: 'g1',
      sharedBy: 'leaver',
      deletedAt: 9,
    });
    await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', ['leaver']);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it('removes the seat when the other PLC no longer has the leaver', async () => {
    const s = seed();
    s.store.set('plcs/p2', { memberUids: ['someone'] });
    s.store.set('plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'other' });
    await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', ['leaver']);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it('keeps the seat when the cross-PLC lookup fails', async () => {
    const s = seed();
    s.hooks.beforeQuery = (label) => {
      if (label.startsWith('group:')) throw new Error('index building');
    };
    const removed = await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', [
      'leaver',
    ]);
    expect(removed).toBe(0);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead', 'leaver']);
  });

  it('skips header ids that are not a single doc id and missing groups', async () => {
    const s = seed();
    s.store.set('plcs/p1/quizzes/bad', {
      syncGroupId: 'a/b/c',
      sharedBy: 'lead',
    });
    s.store.set('plcs/p1/quizzes/gone', {
      syncGroupId: 'missing',
      sharedBy: 'lead',
    });
    await expect(
      revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', ['leaver'])
    ).resolves.toBe(3);
  });

  it('does nothing for a non-participant or an empty list', async () => {
    const s = seed();
    expect(
      await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', ['stranger'])
    ).toBe(0);
    expect(await revokeDepartedSyncSeats(s.db as unknown as Db, 'p1', [])).toBe(
      0
    );
    expect(s.writes).toEqual([]);
  });
});
