import type { GradingPeriodSetDoc } from '@/functions/src/shared/gradebookCore';

export interface GradingPeriodSet extends GradingPeriodSetDoc {
  id: string;
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parsePeriodSet(
  id: string,
  raw: Record<string, unknown>
): GradingPeriodSet {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const periods = Array.isArray(raw.periods)
    ? (raw.periods as unknown[]).flatMap((p) => {
        if (!p || typeof p !== 'object') return [];
        const r = p as Record<string, unknown>;
        return [
          {
            id: str(r.id),
            label: str(r.label),
            start: str(r.start),
            end: str(r.end),
          },
        ];
      })
    : [];
  return {
    id,
    name: str(raw.name) || 'Grading periods',
    orgId: str(raw.orgId),
    buildingIds: Array.isArray(raw.buildingIds)
      ? (raw.buildingIds as unknown[]).filter(
          (b): b is string => typeof b === 'string'
        )
      : [],
    periods,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

export const PERIOD_PRESETS: Record<'quarters' | 'semesters', string[]> = {
  quarters: ['Q1', 'Q2', 'Q3', 'Q4'],
  semesters: ['S1', 'S2'],
};
