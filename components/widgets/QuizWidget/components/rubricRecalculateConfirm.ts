import type { DialogContextValue } from '@/context/DialogContextValue';

export const confirmRubricRecalculate = async (
  showConfirm: DialogContextValue['showConfirm'],
  count: number
): Promise<boolean> =>
  count === 0 ||
  showConfirm(
    `This change will recalculate the score for ${count} student${count === 1 ? '' : 's'}. Send grades again if they were already sent.`,
    {
      title: 'Recalculate scores?',
      variant: 'warning',
      confirmLabel: 'Recalculate',
    }
  );
