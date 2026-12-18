import { useCallback } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { claimBoardTrigger } from '@/utils/boardTriggerClaim';

export const useBoardTriggerClaim = (widgetId: string) => {
  const { activeDashboard } = useDashboard();
  const board = activeDashboard?.widgets.some((w) => w.id === widgetId)
    ? activeDashboard
    : undefined;
  const boardId =
    board && !(board.linkedShareRole === 'viewer' && !board.linkedShareEnded)
      ? board.id
      : undefined;
  return useCallback(
    (value: number) => claimBoardTrigger(boardId, widgetId, value),
    [boardId, widgetId]
  );
};
