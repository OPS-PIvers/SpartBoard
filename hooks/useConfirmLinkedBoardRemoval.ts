import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import type { BoardDestination } from '@/hooks/useLinkedCollectionSync';

export const useConfirmLinkedBoardRemoval = () => {
  const { t } = useTranslation();
  const { showConfirm } = useDialog();
  const { countLinkedBoardRemovals } = useDashboard();
  return useCallback(
    async (
      boardIds: string[],
      destination: BoardDestination
    ): Promise<boolean> => {
      if (countLinkedBoardRemovals(boardIds, destination) === 0) return true;
      const label = t('boardsModal.removeSharedBoardConfirmLabel', {
        defaultValue: 'Remove',
      });
      return showConfirm(
        t('boardsModal.removeSharedBoardConfirm', {
          defaultValue: 'Remove this board for everyone in the shared folder?',
        }),
        { title: label, variant: 'danger', confirmLabel: label }
      );
    },
    [t, showConfirm, countLinkedBoardRemovals]
  );
};

export const useConfirmLinkedCollectionMove = () => {
  const { t } = useTranslation();
  const { showConfirm } = useDialog();
  const { countLinkedCollectionMoveRemovals } = useDashboard();
  return useCallback(
    async (
      collectionId: string,
      destination: string | null
    ): Promise<boolean> => {
      if (countLinkedCollectionMoveRemovals(collectionId, destination) === 0) {
        return true;
      }
      const label = t('boardsModal.removeSharedBoardConfirmLabel', {
        defaultValue: 'Remove',
      });
      return showConfirm(
        t('boardsModal.removeSharedCollectionConfirm', {
          defaultValue:
            'Remove this folder and its boards for everyone in the shared folder?',
        }),
        { title: label, variant: 'danger', confirmLabel: label }
      );
    },
    [t, showConfirm, countLinkedCollectionMoveRemovals]
  );
};
