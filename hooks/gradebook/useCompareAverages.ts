import { useContext, useMemo } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useGradebookSource } from '@/hooks/useGradebookSource';
import {
  gradebookDocId,
  isSessionRow,
  resolveFinalScore,
  sessionStudentUids,
  type GradebookColumnConfig,
  type GradebookSettingsBody,
  type ProficiencyScale,
} from '@/functions/src/shared/gradebookCore';
import { rowLookup } from '@/utils/gradebook/gradebookModel';
import { countedPct, mean } from '@/utils/analysis/analysisData';

const NO_BUILDINGS: string[] = [];

export function useCompareAverages(
  rosterId: string | null,
  configs: ReadonlyMap<string, GradebookColumnConfig | null>,
  now: number,
  settings: GradebookSettingsBody,
  scale: ProficiencyScale
): Map<string, number | null> | null {
  const auth = useContext(AuthContext);
  const source = useGradebookSource(
    rosterId ? (auth?.user?.uid ?? null) : null,
    rosterId,
    auth?.orgId ?? null,
    auth?.selectedBuildings ?? NO_BUILDINGS,
    { settings, scale, loading: false }
  );
  return useMemo(() => {
    if (!rosterId || source.status !== 'ready') return null;
    const marks = new Map(
      source.marks.map((m) => [gradebookDocId(m.sessionId, m.studentUid), m])
    );
    const rowOf = rowLookup(source.rows).row;
    const uidsBySession = new Map<string, Set<string>>();
    for (const r of source.rows) {
      const uids = uidsBySession.get(r.sessionId) ?? new Set<string>();
      for (const uid of isSessionRow(r)
        ? sessionStudentUids(r)
        : [r.studentUid])
        uids.add(uid);
      uidsBySession.set(r.sessionId, uids);
    }
    const values = new Map<string, (number | null)[]>();
    for (const [sessionId, uids] of uidsBySession) {
      const list: (number | null)[] = [];
      for (const uid of uids) {
        const mark = marks.get(gradebookDocId(sessionId, uid)) ?? null;
        const row = rowOf(sessionId, uid, mark);
        if (!row || (row.rosterId && row.rosterId !== rosterId)) continue;
        const final = resolveFinalScore(
          row,
          mark,
          configs.get(sessionId) ?? null,
          {
            flagDefs: source.settings.flags,
            autoFlags: source.settings.autoFlags,
            now,
          }
        );
        list.push(countedPct(final));
      }
      if (list.length > 0) values.set(sessionId, list);
    }
    return new Map([...values].map(([id, v]) => [id, mean(v)]));
  }, [rosterId, source, configs, now]);
}
