import { useBusyIdSet } from '@/hooks/useBusyIdSet';
import type { DashboardContextValue } from '@/context/DashboardContextValue';

export interface UseLibraryDuplicateOptions<T> {
  duplicate: (item: T) => Promise<{ title: string }>;
  addToast: DashboardContextValue['addToast'];
  successMessage?: (copyTitle: string) => string;
  errorMessage?: string;
  onError?: (err: unknown, item: T) => void;
}

export function useLibraryDuplicate<T extends { id: string }>({
  duplicate,
  addToast,
  successMessage,
  errorMessage,
  onError,
}: UseLibraryDuplicateOptions<T>) {
  const busy = useBusyIdSet();
  const run = (item: T): Promise<void> =>
    busy
      .run(item.id, async () => {
        try {
          const copy = await duplicate(item);
          addToast(
            successMessage?.(copy.title) ?? `Duplicated as "${copy.title}".`,
            'success'
          );
        } catch (err) {
          onError?.(err, item);
          addToast(
            errorMessage ??
              (err instanceof Error ? err.message : 'Duplicate failed'),
            'error'
          );
        }
      })
      .then(() => undefined);
  return { duplicate: run, isDuplicating: busy.isBusy };
}
