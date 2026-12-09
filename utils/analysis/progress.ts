import {
  combineEvidence,
  evidenceForCell,
  proficiencyLevel,
  type ProficiencyMethod,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';
import type { AnalysisColumn, AnalysisData } from './analysisData';

type Evidence = { pct: number; at: number };

export interface LevelSharePoint {
  /** Start of the local day of the assessments in this point. */
  at: number;
  titles: string[];
  /** Students at each level, top level first, counting evidence up to this date. */
  counts: number[];
  n: number;
}

const dayStart = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** ANALYSIS.md D17: per target, one point per assessment date with the students at each level so far. */
export function levelProgress(
  data: AnalysisData,
  columns: readonly AnalysisColumn[],
  uids: readonly string[],
  targetIds: readonly string[],
  method: ProficiencyMethod,
  scale: ProficiencyScale
): Map<string, LevelSharePoint[]> {
  const wanted = new Set(targetIds);
  const ordered = [...columns].sort((a, b) => a.sortAt - b.sortAt);
  const seen = new Map<string, Map<string, Evidence[]>>();
  const out = new Map<string, LevelSharePoint[]>();
  for (const c of ordered) {
    const touched = new Set<string>();
    for (const uid of uids) {
      const { row, final } = data.cell(c.sessionId, uid);
      for (const e of evidenceForCell(row, final, c.config)) {
        if (!wanted.has(e.targetId)) continue;
        const byUid = seen.get(e.targetId) ?? new Map<string, Evidence[]>();
        const list = byUid.get(uid) ?? [];
        list.push({ pct: e.pct, at: e.at });
        byUid.set(uid, list);
        seen.set(e.targetId, byUid);
        touched.add(e.targetId);
      }
    }
    for (const targetId of touched) {
      const counts = scale.levels.map(() => 0);
      const byUid = seen.get(targetId) ?? new Map<string, Evidence[]>();
      let n = 0;
      for (const pts of byUid.values()) {
        const level = proficiencyLevel(combineEvidence(pts, method), scale);
        if (level === null) continue;
        counts[level] += 1;
        n += 1;
      }
      const points = out.get(targetId) ?? [];
      const at = dayStart(c.sortAt);
      const last = points[points.length - 1];
      if (last?.at === at) {
        points[points.length - 1] = {
          at,
          titles: [...last.titles, c.title],
          counts,
          n,
        };
      } else {
        points.push({ at, titles: [c.title], counts, n });
      }
      out.set(targetId, points);
    }
  }
  return out;
}
