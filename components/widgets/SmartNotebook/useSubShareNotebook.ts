import { useInSubShare, useShareContent } from '@/hooks/useShareContent';
import type { NotebookItem, SubShareNotebookPayload } from '@/types';

export interface SubShareNotebook {
  active: boolean;
  notebook: NotebookItem | null;
  loading: boolean;
}

export function useSubShareNotebook(
  activeNotebookId: string | null | undefined
): SubShareNotebook {
  const inShare = useInSubShare();
  const bundled = useShareContent<SubShareNotebookPayload>(
    'notebook',
    activeNotebookId
  );
  return {
    active: inShare,
    notebook: bundled.payload?.notebook ?? null,
    loading: bundled.status === 'loading',
  };
}
