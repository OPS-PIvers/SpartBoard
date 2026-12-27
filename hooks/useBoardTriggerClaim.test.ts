import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { BoardLinkedShareContext } from '@/context/boardLinkedShare';
import { useBoardTriggerClaim } from './useBoardTriggerClaim';
import { useDashboard } from '@/context/useDashboard';
import { claimBoardTrigger } from '@/utils/boardTriggerClaim';

vi.mock('@/context/useDashboard');
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'me' } }),
}));
vi.mock('@/utils/boardTriggerClaim', () => ({
  claimBoardTrigger: vi.fn().mockResolvedValue(true),
}));

const inShare = (shareId: string) => ({
  wrapper: ({ children }: { children: ReactNode }) =>
    createElement(BoardLinkedShareContext, { value: shareId }, children),
});

const showing = (activeDashboard: unknown, dashboards: unknown[] = []) =>
  (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    activeDashboard,
    dashboards,
  });

describe('useBoardTriggerClaim', () => {
  beforeEach(() => vi.mocked(claimBoardTrigger).mockClear());

  it('claims on the shown board', async () => {
    showing({ id: 'shown', widgets: [{ id: 'r1' }] });
    const { result } = renderHook(() => useBoardTriggerClaim('r1'));
    await result.current(42);
    expect(claimBoardTrigger).toHaveBeenCalledWith('shown', 'r1', 42);
  });

  it("never claims from a hidden copy, so it can't take the trigger from the device showing the board", async () => {
    showing({ id: 'other', widgets: [{ id: 'x' }] });
    const { result } = renderHook(() => useBoardTriggerClaim('r1'));
    await result.current(1);
    expect(claimBoardTrigger).toHaveBeenCalledWith(undefined, 'r1', 1);
  });

  it('leaves the trigger to the host on a co-teacher or view-only copy', async () => {
    for (const linkedShareRole of ['collaborator', 'viewer']) {
      showing({
        id: 'g',
        linkedShareRole,
        linkedShareHostUid: 'host-uid',
        widgets: [{ id: 'r1' }],
      });
      const { result } = renderHook(() => useBoardTriggerClaim('r1'));
      expect(await result.current(1)).toBe(false);
    }
    expect(claimBoardTrigger).not.toHaveBeenCalled();
  });

  it("claims on the host's copy and on a copy whose share ended", async () => {
    for (const board of [
      { id: 'host', linkedShareRole: 'owner' },
      {
        id: 'left',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-uid',
        linkedShareEnded: true,
      },
      { id: 'legacy', linkedShareRole: 'collaborator' },
    ]) {
      showing({ ...board, widgets: [{ id: 'r1' }] });
      const { result } = renderHook(() => useBoardTriggerClaim('r1'));
      expect(await result.current(1)).toBe(true);
    }
    expect(vi.mocked(claimBoardTrigger).mock.calls).toEqual([
      ['host', 'r1', 1],
      ['left', 'r1', 1],
      ['legacy', 'r1', 1],
    ]);
  });

  it('leaves the trigger to the host on a hidden co-teacher copy', async () => {
    showing({ id: 'other', widgets: [{ id: 'x' }] }, [
      {
        id: 'g',
        linkedShareId: 's1',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-uid',
      },
    ]);
    const { result } = renderHook(
      () => useBoardTriggerClaim('r1'),
      inShare('s1')
    );
    expect(await result.current(1)).toBe(false);
    expect(claimBoardTrigger).not.toHaveBeenCalled();
  });

  it("claims on the host's board when a synced copy shares its link", async () => {
    const copy = {
      id: 'copy',
      linkedShareId: 's1',
      linkedShareRole: 'collaborator',
      linkedShareHostUid: 'host-uid',
      widgets: [{ id: 'r1' }],
    };
    const own = { ...copy, id: 'own', linkedShareRole: 'owner' };
    for (const active of [own, { id: 'other', widgets: [{ id: 'x' }] }]) {
      showing(active, [copy, own]);
      const { result } = renderHook(
        () => useBoardTriggerClaim('r1'),
        inShare('s1')
      );
      expect(await result.current(1)).toBe(true);
    }
    expect(vi.mocked(claimBoardTrigger).mock.calls).toEqual([
      ['own', 'r1', 1],
      [undefined, 'r1', 1],
    ]);
  });

  it('never treats a copy of your own share as a guest copy', async () => {
    showing({
      id: 'copy',
      linkedShareRole: 'collaborator',
      linkedShareHostUid: 'me',
      widgets: [{ id: 'r1' }],
    });
    const { result } = renderHook(() => useBoardTriggerClaim('r1'));
    await result.current(1);
    expect(claimBoardTrigger).toHaveBeenCalledWith('copy', 'r1', 1);
  });

  it('acts without a claim with no board', async () => {
    showing(null);
    const { result } = renderHook(() => useBoardTriggerClaim('r1'));
    await result.current(2);
    expect(claimBoardTrigger).toHaveBeenCalledWith(undefined, 'r1', 2);
  });
});
