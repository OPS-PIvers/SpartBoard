import { use, useCallback } from 'react';
import { BoardLinkedShareContext } from '@/context/boardLinkedShare';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { claimBoardTrigger } from '@/utils/boardTriggerClaim';
import type { Dashboard } from '@/types';

const isLiveGuestCopy = (board: Dashboard, uid: string | undefined) =>
  !!board.linkedShareRole &&
  board.linkedShareRole !== 'owner' &&
  !!board.linkedShareHostUid &&
  board.linkedShareHostUid !== uid &&
  !board.linkedShareEnded;

export const useBoardTriggerClaim = (widgetId: string) => {
  const { activeDashboard, dashboards } = useDashboard();
  const ownShareId = use(BoardLinkedShareContext);
  const { user } = useAuth();
  const board = activeDashboard?.widgets.some((w) => w.id === widgetId)
    ? activeDashboard
    : undefined;
  const shownBoards = board ? [board] : [];
  const ownBoards = !ownShareId
    ? shownBoards
    : activeDashboard?.linkedShareId === ownShareId
      ? [activeDashboard]
      : dashboards.filter((d) => d.linkedShareId === ownShareId);
  const uid = user?.uid;
  const isGuestCopy =
    ownBoards.length > 0 && ownBoards.every((d) => isLiveGuestCopy(d, uid));
  const boardId = board?.id;
  return useCallback(
    (value: number) =>
      isGuestCopy
        ? Promise.resolve(false)
        : claimBoardTrigger(boardId, widgetId, value),
    [isGuestCopy, boardId, widgetId]
  );
};
