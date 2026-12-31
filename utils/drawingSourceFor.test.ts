import { describe, it, expect } from 'vitest';
import { drawingSourceFor } from '@/utils/drawingSourceFor';

const own = { ownerUid: null, ownerDashboardId: null, collaborates: false };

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
    });
    expect(drawingSourceFor(board, false)).toEqual(own);
    expect(
      drawingSourceFor({ ...board, linkedShareEnded: true }, true)
    ).toEqual(own);
    expect(
      drawingSourceFor(
        { ...board, linkedShareHostDashboardId: undefined },
        true
      )
    ).toEqual(own);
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
