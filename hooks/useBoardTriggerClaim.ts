import { use, useCallback } from 'react';
import { BoardLinkedShareContext } from '@/context/boardLinkedShare';
import { useDashboard } from '@/context/useDashboard';
import { claimBoardTrigger } from '@/utils/boardTriggerClaim';

export const useBoardTriggerClaim = (widgetId: string) => {
  const { activeDashboard, dashboards } = useDashboard();
  const ownShareId = use(BoardLinkedShareContext);
  const board = activeDashboard?.widgets.some((w) => w.id === widgetId)
    ? activeDashboard
    : undefined;
  const ownBoard = ownShareId
    ? dashboards.find((d) => d.linkedShareId === ownShareId)
    : board;
  const isGuestCopy =
    !!ownBoard?.linkedShareRole &&
    ownBoard.linkedShareRole !== 'owner' &&
    !!ownBoard.linkedShareHostUid &&
    !ownBoard.linkedShareEnded;
  const boardId = board?.id;
  return useCallback(
    (value: number) =>
      isGuestCopy
        ? Promise.resolve(false)
        : claimBoardTrigger(boardId, widgetId, value),
    [isGuestCopy, boardId, widgetId]
  );
};
