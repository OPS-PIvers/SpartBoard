import type { ConfirmOptions } from '@/context/DialogContextValue';

export const CLOSE_ALL_LABEL = 'Close all';

type ShowConfirm = (
  message: string,
  options?: ConfirmOptions
) => Promise<boolean>;

export function confirmCloseAll(
  showConfirm: ShowConfirm,
  title?: string
): Promise<boolean> {
  const name = title ? `“${title}”` : 'this assignment';
  return showConfirm(
    `Close ${name} for every class? Students lose access. Their work is saved.`,
    {
      title: 'Close for all classes',
      variant: 'warning',
      confirmLabel: CLOSE_ALL_LABEL,
    }
  );
}
