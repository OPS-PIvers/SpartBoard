import {
  combineEvidence,
  evidenceForCell,
  proficiencyLevel,
  type ProficiencyMethod,
  type ProficiencyScale,
} from '@/functions/src/shared/gradebookCore';
import type { AnalysisColumn, AnalysisData } from './analysisData';

type Evidence = { pct: number; at: number };

export interface LevelSharePoint {
  at: number;
  titles: string[];
  counts: number[];
  n: number;
  total: number;
}

const dayStart = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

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
