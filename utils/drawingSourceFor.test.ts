import { describe, it, expect } from 'vitest';
import { drawingSourceFor } from '@/utils/drawingSourceFor';

const own = {
  ownerUid: null,
  ownerDashboardId: null,
  collaborates: false,
  awaitingHost: false,
};

describe('drawingSourceFor', () => {
  it('uses the host board for a viewer', () => {
    expect(
      drawingSourceFor(
        {
          linkedShareRole: 'viewer',
          linkedShareHostUid: 'host',
          linkedShareHostDashboardId: 'hb',
        },
        false
      )
    ).toEqual({
      ownerUid: 'host',
      ownerDashboardId: 'hb',
      collaborates: false,
      awaitingHost: false,
    });
  });

  it('uses the own board for an owner, a collaborator and an unshared board', () => {
    for (const linkedShareRole of [
      'owner',
      'collaborator',
      undefined,
    ] as const) {
      expect(
        drawingSourceFor(
          {
            linkedShareRole,
            linkedShareHostUid: 'host',
            linkedShareHostDashboardId: 'hb',
          },
          false
        )
      ).toEqual(own);
    }
    expect(drawingSourceFor(null, true)).toEqual(own);
  });

  it('uses the own board once the share has ended', () => {
    expect(
      drawingSourceFor(
        {
          linkedShareRole: 'viewer',
          linkedShareEnded: true,
          linkedShareHostUid: 'host',
          linkedShareHostDashboardId: 'hb',
        },
        false
      )
    ).toEqual(own);
  });

  it('uses the own board for an older share with no host board id', () => {
    expect(
      drawingSourceFor(
        {
          linkedShareRole: 'viewer',
          linkedShareHostUid: 'host',
        },
        false
      )
    ).toEqual(own);
  });

  it('uses the host board for a collaborator only while the canvas is shared', () => {
    const board = {
      linkedShareRole: 'collaborator' as const,
      linkedShareHostUid: 'host',
      linkedShareHostDashboardId: 'hb',
    };
    expect(drawingSourceFor(board, true)).toEqual({
      ownerUid: 'host',
      ownerDashboardId: 'hb',
      collaborates: true,
      awaitingHost: false,
    });
    expect(drawingSourceFor(board, false)).toEqual(own);
    expect(
      drawingSourceFor({ ...board, linkedShareEnded: true }, true)
    ).toEqual(own);
    expect(
      drawingSourceFor({ ...board, linkedShareHostDashboardId: null }, true)
    ).toEqual(own);
  });

  it('waits rather than using the own board until the host board is known', () => {
    const waiting = { ...own, collaborates: true, awaitingHost: true };
    const board = { linkedShareRole: 'collaborator' as const };
    expect(
      drawingSourceFor({ ...board, linkedShareHostUid: 'host' }, true)
    ).toEqual(waiting);
    expect(
      drawingSourceFor({ ...board, linkedShareHostDashboardId: 'hb' }, true)
    ).toEqual(waiting);
    expect(
      drawingSourceFor({ ...board, linkedShareEnded: true }, true)
    ).toEqual(own);
    expect(drawingSourceFor(board, false)).toEqual(own);
  });

  it('makes only a live collaborator wait while access is loading', () => {
    const board = {
      linkedShareRole: 'collaborator' as const,
      linkedShareHostUid: 'host',
      linkedShareHostDashboardId: 'hb',
    };
    expect(drawingSourceFor(board, 'loading')).toEqual({
      ...own,
      collaborates: true,
      awaitingHost: true,
    });
    for (const other of [
      { linkedShareEnded: true },
      { linkedShareHostDashboardId: null },
      { linkedShareRole: 'owner' as const },
      { linkedShareRole: undefined },
    ]) {
      expect(drawingSourceFor({ ...board, ...other }, 'loading')).toEqual(own);
    }
    expect(
      drawingSourceFor({ ...board, linkedShareRole: 'viewer' }, 'loading')
    ).toMatchObject({ ownerUid: 'host', awaitingHost: false });
  });

  it('keeps the owner on their own board while the canvas is shared', () => {
    expect(
      drawingSourceFor(
        {
          linkedShareRole: 'owner',
          linkedShareHostUid: 'host',
          linkedShareHostDashboardId: 'hb',
        },
        true
      )
    ).toEqual(own);
  });
});
