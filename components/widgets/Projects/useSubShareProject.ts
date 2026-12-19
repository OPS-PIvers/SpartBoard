import { useInSubShare, useShareContent } from '@/hooks/useShareContent';
import type {
  SubShareProjectGroupView,
  SubShareProjectPayload,
  SubShareProjectRunView,
} from '@/types';

export interface SubShareProject {
  active: boolean;
  run: SubShareProjectRunView | null;
  groups: SubShareProjectGroupView[];
  loading: boolean;
}

export function useSubShareProject(
  projectId: string | null | undefined
): SubShareProject {
  const inShare = useInSubShare();
  const bundled = useShareContent<SubShareProjectPayload>('project', projectId);
  return {
    active: inShare,
    run: bundled.payload?.run ?? null,
    groups: bundled.payload?.groups ?? [],
    loading: bundled.status === 'loading',
  };
}
