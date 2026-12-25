import type { DialogContextValue } from '@/context/DialogContextValue';

const RESEND_NOTE = {
  quiz: ' Send grades again if they were already sent.',
  writing: '',
} as const;

export const confirmRubricRecalculate = async (
  showConfirm: DialogContextValue['showConfirm'],
  count: number,
  kind: keyof typeof RESEND_NOTE
): Promise<boolean> =>
  count === 0 ||
  showConfirm(
    `This change will recalculate the score for ${count} student${count === 1 ? '' : 's'}.${RESEND_NOTE[kind]}`,
    {
      title: 'Recalculate scores?',
      variant: 'warning',
      confirmLabel: 'Recalculate',
    }
  );
