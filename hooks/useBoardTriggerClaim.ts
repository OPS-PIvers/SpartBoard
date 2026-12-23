import { useCallback } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { claimBoardTrigger } from '@/utils/boardTriggerClaim';

export const useBoardTriggerClaim = (widgetId: string) => {
  const { activeDashboard } = useDashboard();
  const board = activeDashboard?.widgets.some((w) => w.id === widgetId)
    ? activeDashboard
    : undefined;
  const isGuestCopy =
    !!board?.linkedShareRole &&
    board.linkedShareRole !== 'owner' &&
    !board.linkedShareEnded;
  const boardId = board?.id;
  return useCallback(
    (value: number) =>
      isGuestCopy
        ? Promise.resolve(false)
        : claimBoardTrigger(boardId, widgetId, value),
    [isGuestCopy, boardId, widgetId]
  );
};
