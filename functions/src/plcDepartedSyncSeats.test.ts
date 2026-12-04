import { describe, expect, it } from 'vitest';
import { makeStubFirestore } from './testing/stubFirestore';
import {
  departedMemberUids,
  revokeDepartedSyncSeats,
} from './plcDepartedSyncSeats';
import { isEmptyGroup } from './gcPlcOrphans';
import { stampSeatsForDeletedHeader } from './plcHeaderSeatStamp';

type Db = Parameters<typeof revokeDepartedSyncSeats>[0];

// Timeline: PLC roots at 100, headers at 200+, PLC joins after their header.
const joined = { joinedAt: 300 };
const owner = { joinedAt: 50 };

function seed() {
  const s = makeStubFirestore({
    'plcs/p1': { memberUids: ['lead'] },
    'plcs/p1/quizzes/h1': { syncGroupId: 'g1', sharedBy: 'lead' },
    'plcs/p1/quizzes/h2': { syncGroupId: 'g2', sharedBy: 'leaver' },
    'plcs/p1/assignments/h3': { syncGroupId: 'g3', sharedBy: 'lead' },
    'plcs/p1/video_activities/v1': { syncGroupId: 'vg1', sharedBy: 'lead' },
    'synced_quizzes/g1': { participants: { lead: owner, leaver: joined } },
    'synced_quizzes/g2': { participants: { lead: joined, leaver: owner } },
    'synced_quizzes/g3': { participants: { lead: owner, leaver: joined } },
    'synced_video_activities/vg1': {
      participants: { lead: owner, leaver: joined },
    },
  });
  for (const [path, at] of [
    ['plcs/p1', 100],
    ['plcs/p1/quizzes/h1', 200],
    ['plcs/p1/quizzes/h2', 200],
    ['plcs/p1/assignments/h3', 200],
    ['plcs/p1/video_activities/v1', 200],
  ] as const) {
    s.createTimes.set(path, at);
  }
  return s;
}

type Stub = ReturnType<typeof seed>;

const put = (
  s: Stub,
  path: string,
  data: Record<string, unknown>,
  at = 250
) => {
  s.store.set(path, data);
  s.createTimes.set(path, at);
};

const participantsOf = (s: Stub, path: string): string[] =>
  Object.keys((s.get(path)?.participants as Record<string, unknown>) ?? {});

const revoke = (s: Stub, uids = ['leaver'], now?: number, plcId = 'p1') =>
  revokeDepartedSyncSeats(s.db as unknown as Db, plcId, uids, now);

const seatOf = (s: Stub, path: string, uid = 'leaver') =>
  (s.get(path)?.participants as Record<string, unknown> | undefined)?.[uid];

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
    expect(await revoke(s, ['leaver'], 5)).toBe(3);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
    expect(participantsOf(s, 'synced_quizzes/g3')).toEqual(['lead']);
    expect(participantsOf(s, 'synced_video_activities/vg1')).toEqual(['lead']);
    expect(s.get('synced_quizzes/g1')?.updatedAt).toBe(5);
  });

  it('keeps the seat on a group the leaver brought into this PLC', async () => {
    const s = seed();
    // Even when their clock ran ahead of the server's header time.
    s.store.set('synced_quizzes/g2', {
      participants: { lead: joined, leaver: { joinedAt: 900 } },
    });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g2')).toEqual(['lead', 'leaver']);
  });

  it('removes a seat stamped as granted by this PLC and keeps other stamps', async () => {
    const s = seed();
    put(s, 'plcs/p9', { memberUids: ['leaver'] }, 100);
    s.store.set('synced_quizzes/g1', {
      participants: {
        lead: owner,
        leaver: { joinedAt: 10, via: 'plc', plcId: 'p1' },
      },
    });
    s.store.set('synced_quizzes/g3', {
      participants: {
        lead: owner,
        leaver: { joinedAt: 300, via: 'plc', plcId: 'p9' },
      },
    });
    s.store.set('synced_video_activities/vg1', {
      participants: { lead: owner, leaver: { joinedAt: 300, via: 'share' } },
    });
    expect(await revoke(s)).toBe(1);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
    expect(participantsOf(s, 'synced_quizzes/g3')).toEqual(['lead', 'leaver']);
    expect(participantsOf(s, 'synced_video_activities/vg1')).toEqual([
      'lead',
      'leaver',
    ]);
  });

  it("ignores the leaver's own duplicate header in this PLC", async () => {
    const s = seed();
    put(s, 'plcs/p1/quizzes/dup', { syncGroupId: 'g1', sharedBy: 'leaver' });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it("ignores docs in the leaver's own library", async () => {
    const s = seed();
    put(s, 'users/leaver/quizzes/q', { syncGroupId: 'g1', sharedBy: 'leaver' });
    put(s, 'users/leaver/video_activities/v', {
      syncGroupId: 'vg1',
      sharedBy: 'leaver',
    });
    expect(await revoke(s)).toBe(3);
  });

  it('ignores a header the leaver planted in a PLC of their own', async () => {
    const s = seed();
    put(s, 'plcs/p2', { memberUids: ['leaver'] }, 100);
    put(s, 'plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'leaver' });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it('keeps a seat a teammate shares with the leaver through another PLC', async () => {
    const s = seed();
    put(
      s,
      'plcs/p2',
      {
        memberUids: ['leaver', 'lead'],
        members: { leaver: { role: 'member' } },
      },
      100
    );
    put(s, 'plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'lead' });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead', 'leaver']);
    expect(participantsOf(s, 'synced_quizzes/g3')).toEqual(['lead']);
  });

  it('does not count another PLC where the leaver is a viewer or removed', async () => {
    const s = seed();
    put(
      s,
      'plcs/p2',
      { memberUids: ['leaver'], members: { leaver: { role: 'viewer' } } },
      100
    );
    put(s, 'plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'lead' });
    put(
      s,
      'plcs/p3',
      { memberUids: ['leaver'], members: { leaver: { status: 'removed' } } },
      100
    );
    put(s, 'plcs/p3/quizzes/x', { syncGroupId: 'g1', sharedBy: 'lead' });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it('ignores an unshared header in another PLC', async () => {
    const s = seed();
    put(s, 'plcs/p2', { memberUids: ['leaver'] }, 100);
    put(s, 'plcs/p2/quizzes/x', {
      syncGroupId: 'g1',
      sharedBy: 'lead',
      deletedAt: 9,
    });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it('removes the seat when the other PLC no longer has the leaver', async () => {
    const s = seed();
    put(s, 'plcs/p2', { memberUids: ['someone'] }, 100);
    put(s, 'plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'lead' });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it('retries a failed cross-PLC lookup', async () => {
    const s = seed();
    put(s, 'plcs/p2', { memberUids: ['leaver', 'lead'] }, 100);
    put(s, 'plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'lead' });
    let failures = 0;
    s.hooks.beforeQuery = (label) => {
      if (label === 'plcs' && failures++ === 0) throw new Error('blip');
    };
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead', 'leaver']);
  });

  it('removes a PLC-granted seat when the cross-PLC lookup keeps failing', async () => {
    const s = seed();
    s.hooks.beforeQuery = (label) => {
      if (label === 'plcs') throw new Error('index building');
    };
    expect(await revoke(s)).toBe(3);
    expect(participantsOf(s, 'synced_quizzes/g2')).toEqual(['lead', 'leaver']);
  });

  it('leaves a group the leaver made through a share link when a teammate plants a header for it', async () => {
    const s = seed();
    s.store.set('synced_quizzes/mine', {
      participants: { leaver: owner, mallory: { joinedAt: 120, via: 'share' } },
    });
    put(s, 'plcs/p1/quizzes/plant', {
      syncGroupId: 'mine',
      sharedBy: 'mallory',
    });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/mine')).toEqual([
      'leaver',
      'mallory',
    ]);
  });

  it('never reaps a group the PLC did not grant, even when the leaver is its only participant', async () => {
    const s = seed();
    s.store.set('synced_quizzes/solo', { participants: { leaver: owner } });
    put(s, 'plcs/p1/quizzes/plant', {
      syncGroupId: 'solo',
      sharedBy: 'mallory',
    });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/solo')).toEqual(['leaver']);
    expect(isEmptyGroup(s.get('synced_quizzes/solo') ?? {})).toBe(false);
  });

  it('keeps a share-link seat that predates the PLC header', async () => {
    const s = seed();
    s.store.set('synced_quizzes/g1', {
      participants: { lead: owner, leaver: { joinedAt: 150 } },
    });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead', 'leaver']);
  });

  it('removes a seat stamped for a PLC the member has left or that is gone', async () => {
    const s = seed();
    put(s, 'plcs/p8', { memberUids: ['someone'] }, 100);
    s.store.set('synced_quizzes/g1', {
      participants: {
        lead: owner,
        leaver: { joinedAt: 300, via: 'plc', plcId: 'p8' },
      },
    });
    s.store.set('synced_quizzes/g3', {
      participants: {
        lead: owner,
        leaver: { joinedAt: 300, via: 'plc', plcId: 'gone' },
      },
    });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
    expect(participantsOf(s, 'synced_quizzes/g3')).toEqual(['lead']);
  });

  it.each([
    ['stamped', { joinedAt: 300, via: 'plc', plcId: 'p1' }],
    ['unstamped', { joinedAt: 300 }],
  ])(
    'ends a %s seat after leaving both PLCs one after the other',
    async (_label, leaverSeat) => {
      const s = seed();
      s.store.set('synced_quizzes/g1', {
        participants: { lead: owner, leaver: leaverSeat },
      });
      put(s, 'plcs/p2', { memberUids: ['leaver', 'lead'] }, 100);
      put(s, 'plcs/p2/quizzes/x', { syncGroupId: 'g1', sharedBy: 'lead' }, 400);
      await revoke(s);
      expect(seatOf(s, 'synced_quizzes/g1')).toEqual({
        joinedAt: 300,
        via: 'plc',
        plcId: 'p2',
      });
      s.store.set('plcs/p2', { memberUids: ['lead'] });
      expect(await revoke(s, ['leaver'], 7, 'p2')).toBe(1);
      expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
    }
  );

  it('never treats a seat without a numeric joinedAt as granted by the PLC', async () => {
    const s = seed();
    s.store.set('synced_quizzes/g1', {
      participants: { lead: owner, leaver: {} },
    });
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead', 'leaver']);
  });

  it('skips header ids that are not a single doc id and missing groups', async () => {
    const s = seed();
    put(s, 'plcs/p1/quizzes/bad', { syncGroupId: 'a/b/c', sharedBy: 'lead' });
    put(s, 'plcs/p1/quizzes/gone', {
      syncGroupId: 'missing',
      sharedBy: 'lead',
    });
    await expect(revoke(s)).resolves.toBe(3);
  });

  it('ends a seat stamped by this PLC after every header naming the group is gone', async () => {
    const s = seed();
    s.store.set('synced_quizzes/orphan', {
      participants: {
        lead: owner,
        leaver: { joinedAt: 300, via: 'plc', plcId: 'p1' },
      },
    });
    s.store.set('synced_video_activities/vorphan', {
      participants: {
        lead: owner,
        leaver: { joinedAt: 300, via: 'plc', plcId: 'p1' },
      },
    });
    s.store.set('synced_quizzes/other', {
      participants: {
        lead: owner,
        leaver: { joinedAt: 300, via: 'plc', plcId: 'p9' },
      },
    });
    expect(await revoke(s)).toBe(5);
    expect(participantsOf(s, 'synced_quizzes/orphan')).toEqual(['lead']);
    expect(participantsOf(s, 'synced_video_activities/vorphan')).toEqual([
      'lead',
    ]);
    expect(participantsOf(s, 'synced_quizzes/other')).toEqual([
      'lead',
      'leaver',
    ]);
  });

  it('still revokes header-linked seats when the stamp lookup fails', async () => {
    const s = seed();
    s.hooks.beforeQuery = (label) => {
      if (label.startsWith('synced_')) throw new Error('blip');
    };
    expect(await revoke(s)).toBe(3);
  });

  it('does nothing for a non-participant or an empty list', async () => {
    const s = seed();
    expect(await revoke(s, ['stranger'])).toBe(0);
    expect(await revoke(s, [])).toBe(0);
    expect(s.writes).toEqual([]);
  });
});

describe('stampSeatsForDeletedHeader', () => {
  const del = async (
    s: Stub,
    path: string,
    kind: 'quiz' | 'video-activity'
  ) => {
    const parts = path.split('/');
    const snap = await (s.db as unknown as Db)
      .collection(parts[0])
      .doc(parts[1])
      .collection(parts[2])
      .doc(parts[3])
      .get();
    s.store.delete(path);
    return stampSeatsForDeletedHeader(
      s.db as unknown as Db,
      parts[1],
      kind,
      snap
    );
  };

  it('stamps the legacy seats the header granted, so a later departure still ends them', async () => {
    const s = seed();
    s.store.set('plcs/p1', { memberUids: ['lead', 'leaver'] });
    expect(await del(s, 'plcs/p1/quizzes/h1', 'quiz')).toBe(1);
    expect(seatOf(s, 'synced_quizzes/g1')).toEqual({
      joinedAt: 300,
      via: 'plc',
      plcId: 'p1',
    });
    // The lead created the group before the PLC had it.
    expect(seatOf(s, 'synced_quizzes/g1', 'lead')).toEqual(owner);
    s.store.set('plcs/p1', { memberUids: ['lead'] });
    // A re-share by the leaver no longer changes the verdict.
    put(
      s,
      'plcs/p1/quizzes/again',
      { syncGroupId: 'g1', sharedBy: 'leaver' },
      500
    );
    await revoke(s);
    expect(participantsOf(s, 'synced_quizzes/g1')).toEqual(['lead']);
  });

  it('stamps video groups too', async () => {
    const s = seed();
    s.store.set('plcs/p1', { memberUids: ['lead', 'leaver'] });
    expect(await del(s, 'plcs/p1/video_activities/v1', 'video-activity')).toBe(
      1
    );
    s.store.set('plcs/p1', { memberUids: ['lead'] });
    await revoke(s);
    expect(participantsOf(s, 'synced_video_activities/vg1')).toEqual(['lead']);
  });

  it('leaves seats the PLC did not grant and stamped seats alone', async () => {
    const s = seed();
    s.store.set('plcs/p1', {
      memberUids: ['lead', 'leaver', 'early', 'sharer', 'other'],
    });
    s.store.set('synced_quizzes/g1', {
      participants: {
        lead: owner,
        early: { joinedAt: 150 },
        sharer: { joinedAt: 300, via: 'share' },
        other: { joinedAt: 300, via: 'plc', plcId: 'p9' },
      },
    });
    expect(await del(s, 'plcs/p1/quizzes/h1', 'quiz')).toBe(0);
    expect(s.writes).toEqual([]);
    // The member who brought the group in stays unstamped; the teammate who joined is stamped.
    expect(await del(s, 'plcs/p1/quizzes/h2', 'quiz')).toBe(1);
    expect(seatOf(s, 'synced_quizzes/g2')).toEqual(owner);
    expect(seatOf(s, 'synced_quizzes/g2', 'lead')).toMatchObject({
      via: 'plc',
      plcId: 'p1',
    });
  });

  it('never stamps a participant who was only ever in another PLC', async () => {
    const s = seed();
    s.store.set('plcs/p1', {
      memberUids: ['lead', 'leaver'],
      members: { gone: { role: 'member', status: 'removed' } },
    });
    s.store.set('synced_quizzes/g1', {
      participants: {
        lead: owner,
        leaver: joined,
        gone: joined,
        cal: joined,
      },
    });
    put(s, 'plcs/pB', { memberUids: ['cal', 'lead'] }, 100);
    put(s, 'plcs/pB/quizzes/hB', { syncGroupId: 'g1', sharedBy: 'lead' });
    expect(await del(s, 'plcs/p1/quizzes/h1', 'quiz')).toBe(2);
    expect(seatOf(s, 'synced_quizzes/g1', 'cal')).toEqual(joined);
    expect(seatOf(s, 'synced_quizzes/g1', 'gone')).toMatchObject({
      plcId: 'p1',
    });
    // Cal leaving the other PLC still ends the seat it granted.
    s.store.set('plcs/pB', { memberUids: ['lead'] });
    expect(await revoke(s, ['cal'], 7, 'pB')).toBe(1);
    expect(seatOf(s, 'synced_quizzes/g1', 'cal')).toBeUndefined();
  });

  it('does nothing once the PLC root is gone', async () => {
    const s = seed();
    s.store.delete('plcs/p1');
    expect(await del(s, 'plcs/p1/quizzes/h1', 'quiz')).toBe(0);
    expect(seatOf(s, 'synced_quizzes/g1')).toEqual(joined);
  });
});
