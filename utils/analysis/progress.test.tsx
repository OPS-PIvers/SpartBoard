import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  DEFAULT_PROFICIENCY_SCALE,
  type FinalScore,
  type GradeIndexRow,
} from '@/utils/gradebook/gradebookCore';
import { LevelProgress } from '@/components/analysis/charts/LevelProgress';
import type { AnalysisColumn, AnalysisData } from './analysisData';
import { levelProgress } from './progress';

const scale = DEFAULT_PROFICIENCY_SCALE;
const DAY = 86_400_000;
const t0 = new Date(2026, 10, 2, 9).getTime();

const final = (pct: number): FinalScore => ({
  status: 'scored',
  points: pct,
  max: 100,
  pct,
  source: 'raw',
  flagId: null,
  rawPoints: pct,
  flags: [],
  counts: true,
});

const row = (
  sessionId: string,
  uid: string,
  at: number,
  pct: number
): GradeIndexRow => ({
  kind: 'quiz',
  sessionId,
  studentUid: uid,
  ownerUid: 't',
  editorUids: [],
  rosterIds: ['r'],
  classIds: [],
  title: sessionId,
  rawPct: pct,
  points: pct,
  max: 100,
  state: 'scored',
  submittedAt: at,
  dueAt: null,
  openAt: null,
  closeAt: null,
  createdAt: at,
  attempts: [],
  targetEvidence: [
    { targetId: 'rl1', kind: 'standard', earned: pct, possible: 100 },
  ],
  published: true,
  assigned: true,
  updatedAt: at,
});

const col = (sessionId: string, at: number): AnalysisColumn => ({
  sessionId,
  kind: 'quiz',
  title: sessionId.toUpperCase(),
  sortAt: at,
  categoryId: 'a',
  completionOnly: false,
  ungradedCount: 0,
  config: null,
});

// q1 and q2 share a day; q3 is a week later. Ann climbs 50 -> 95, Ben scores only on q3.
const at: Record<string, number> = {
  q1: t0,
  q2: t0 + 3_600_000,
  q3: t0 + 7 * DAY,
};
const scores: Record<string, Record<string, number>> = {
  ann: { q1: 50, q3: 95 },
  ben: { q3: 70 },
};
const columns = [col('q3', at.q3), col('q1', at.q1), col('q2', at.q2)];
const data: AnalysisData = {
  students: [
    { uid: 'ann', studentId: 'a', name: 'Avery, Ann' },
    { uid: 'ben', studentId: 'b', name: 'Bell, Ben' },
  ],
  columns,
  cell: (sessionId, uid) => {
    const pct = scores[uid][sessionId];
    return pct === undefined
      ? {
          row: null,
          final: { ...final(0), status: 'empty', pct: null, counts: false },
        }
      : { row: row(sessionId, uid, at[sessionId], pct), final: final(pct) };
  },
};

describe('levelProgress', () => {
  it('puts one point per assessment date with the levels so far', () => {
    const points = levelProgress(
      data,
      columns,
      ['ann', 'ben'],
      ['rl1'],
      'recent',
      scale
    ).get('rl1');
    expect(points).toHaveLength(2);
    expect(points?.[0].titles).toEqual(['Q1']);
    expect(points?.[0].n).toBe(1);
    expect(points?.[0].counts[scale.levels.length - 1]).toBe(1);
    expect(points?.[1].n).toBe(2);
    expect(points?.[1].total).toBe(2);
    expect(points?.[1].counts[0]).toBe(1);
  });

  it('draws a chart per standard with its top-level share and a data table', () => {
    const progress = levelProgress(
      data,
      columns,
      ['ann', 'ben'],
      ['rl1'],
      'recent',
      scale
    );
    render(
      <LevelProgress
        scale={scale}
        targets={[{ id: 'rl1', code: 'RL.1', label: 'RL.1' }]}
        progress={progress}
      />
    );
    expect(screen.getByRole('img', { name: /RL\.1: 50% / })).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('says so when no standard has evidence', () => {
    render(
      <LevelProgress
        scale={scale}
        targets={[{ id: 'rl1', code: 'RL.1', label: 'RL.1' }]}
        progress={new Map()}
      />
    );
    expect(screen.getByText('No tagged evidence yet.')).toBeTruthy();
  });
});
