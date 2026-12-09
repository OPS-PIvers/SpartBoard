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
  /** Start of the local day the evidence in this point was submitted. */
  at: number;
  titles: string[];
  /** Students at each level, top level first, counting evidence submitted by the end of this day. */
  counts: number[];
  /** Students with evidence so far. */
  n: number;
  /** Students in the selection. */
  total: number;
}

const dayStart = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** ANALYSIS.md D17: per target, one point per submission date with the students at each level so far. */
export function levelProgress(
  data: AnalysisData,
  columns: readonly AnalysisColumn[],
  uids: readonly string[],
  targetIds: readonly string[],
  method: ProficiencyMethod,
  scale: ProficiencyScale
): Map<string, LevelSharePoint[]> {
  const wanted = new Set(targetIds);
  const events: {
    targetId: string;
    uid: string;
    pct: number;
    at: number;
    title: string;
  }[] = [];
  for (const c of columns) {
    for (const uid of uids) {
      const { row, final } = data.cell(c.sessionId, uid);
      for (const e of evidenceForCell(row, final, c.config)) {
        if (wanted.has(e.targetId)) events.push({ ...e, uid, title: c.title });
      }
    }
  }
  events.sort((a, b) => a.at - b.at);

  const seen = new Map<string, Map<string, Evidence[]>>();
  const out = new Map<string, LevelSharePoint[]>();
  let i = 0;
  while (i < events.length) {
    const day = dayStart(events[i].at);
    const titles = new Map<string, Set<string>>();
    for (; i < events.length && dayStart(events[i].at) === day; i++) {
      const e = events[i];
      const byUid = seen.get(e.targetId) ?? new Map<string, Evidence[]>();
      const list = byUid.get(e.uid) ?? [];
      list.push({ pct: e.pct, at: e.at });
      byUid.set(e.uid, list);
      seen.set(e.targetId, byUid);
      const t = titles.get(e.targetId) ?? new Set<string>();
      t.add(e.title);
      titles.set(e.targetId, t);
    }
    for (const [targetId, t] of titles) {
      const counts = scale.levels.map(() => 0);
      let n = 0;
      for (const pts of seen.get(targetId)?.values() ?? []) {
        const level = proficiencyLevel(combineEvidence(pts, method), scale);
        if (level === null) continue;
        counts[level] += 1;
        n += 1;
      }
      const points = out.get(targetId) ?? [];
      points.push({ at: day, titles: [...t], counts, n, total: uids.length });
      out.set(targetId, points);
    }
  }
  return out;
}
