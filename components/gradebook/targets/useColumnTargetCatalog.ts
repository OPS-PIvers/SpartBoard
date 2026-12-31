import { useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { useStandardsCatalog } from '@/hooks/useStandardsCatalog';
import { useLearningTargetSources } from '@/hooks/useLearningTargets';
import {
  parentTagFromBenchmarkTag,
  tagFromBenchmark,
  tagFromTarget,
} from '@/utils/learningTargets';
import type { GradebookTargetTag } from '@/functions/src/shared/gradebookCore';

export function useColumnTargetCatalog(): {
  entries: { tag: GradebookTargetTag }[];
} {
  const { effectiveGrades } = useAuth();
  const { benchmarks } = useStandardsCatalog();
  const { sources } = useLearningTargetSources();

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const out: { tag: GradebookTargetTag }[] = [];
    const add = (tag: GradebookTargetTag) => {
      if (seen.has(tag.id)) return;
      seen.add(tag.id);
      out.push({ tag });
    };
    const grades = new Set(effectiveGrades);
    for (const b of benchmarks) {
      if (grades.size > 0 && !grades.has(b.grade)) continue;
      const standard = parentTagFromBenchmarkTag(tagFromBenchmark(b));
      if (standard) add(standard);
    }
    for (const source of sources) {
      for (const t of source.list?.targets ?? []) {
        if (!t.archived) add(tagFromTarget(t, source.kind, source.ownerId));
      }
    }
    return out;
  }, [sources, benchmarks, effectiveGrades]);

  return { entries };
}
