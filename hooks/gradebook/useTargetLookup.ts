import { useCallback, useMemo } from 'react';
import { useStandardsCatalog } from '@/hooks/useStandardsCatalog';
import { useLearningTargetSources } from '@/hooks/useLearningTargets';
import type { GradebookTargetTag } from '@/functions/src/shared/gradebookCore';

export function useTargetLookup(): (
  id: string
) => GradebookTargetTag | undefined {
  const { benchmarks } = useStandardsCatalog();
  const { sources } = useLearningTargetSources();
  const byId = useMemo(() => {
    const map = new Map<string, GradebookTargetTag>(
      benchmarks.map((b) => [
        b.id,
        { id: b.id, kind: 'standard', code: b.code, label: b.text },
      ])
    );
    for (const source of sources)
      for (const t of source.list?.targets ?? [])
        map.set(t.id, {
          id: t.id,
          kind: source.kind,
          ...(source.ownerId ? { ownerId: source.ownerId } : {}),
          code: t.code ?? t.label,
          label: t.label,
        });
    return map;
  }, [benchmarks, sources]);
  return useCallback((id: string) => byId.get(id), [byId]);
}
