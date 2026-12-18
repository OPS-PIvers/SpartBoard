import { useInSubShare, useShareContent } from '@/hooks/useShareContent';
import type {
  SubShareCustomWidgetPayload,
  SubShareCustomWidgetView,
} from '@/types';

export interface SubShareCustomWidget {
  active: boolean;
  doc: SubShareCustomWidgetView | null;
  loading: boolean;
}

export function useSubShareCustomWidget(
  customWidgetId: string | null | undefined
): SubShareCustomWidget {
  const inShare = useInSubShare();
  const bundled = useShareContent<SubShareCustomWidgetPayload>(
    'customWidget',
    customWidgetId
  );
  return {
    active: inShare,
    doc: bundled.payload?.doc ?? null,
    loading: bundled.status === 'loading',
  };
}
