import { describe, it, expect } from 'vitest';
import { drawingSourceFor } from '@/utils/drawingSourceFor';

const own = { ownerUid: null, ownerDashboardId: null };

describe('drawingSourceFor', () => {
  it('uses the host board for a viewer', () => {
    expect(
      drawingSourceFor({
        linkedShareRole: 'viewer',
        linkedShareHostUid: 'host',
        linkedShareHostDashboardId: 'hb',
      })
    ).toEqual({ ownerUid: 'host', ownerDashboardId: 'hb' });
  });

  it('uses the own board for an owner, a collaborator and an unshared board', () => {
    for (const linkedShareRole of [
      'owner',
      'collaborator',
      undefined,
    ] as const) {
      expect(
        drawingSourceFor({
          linkedShareRole,
          linkedShareHostUid: 'host',
          linkedShareHostDashboardId: 'hb',
        })
      ).toEqual(own);
    }
    expect(drawingSourceFor(null)).toEqual(own);
  });

  it('uses the own board once the share has ended', () => {
    expect(
      drawingSourceFor({
        linkedShareRole: 'viewer',
        linkedShareEnded: true,
        linkedShareHostUid: 'host',
        linkedShareHostDashboardId: 'hb',
      })
    ).toEqual(own);
  });

  it('uses the own board for an older share with no host board id', () => {
    expect(
      drawingSourceFor({
        linkedShareRole: 'viewer',
        linkedShareHostUid: 'host',
      })
    ).toEqual(own);
  });
});
