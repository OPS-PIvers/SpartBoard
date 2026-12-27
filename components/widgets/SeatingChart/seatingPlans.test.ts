import { describe, it, expect } from 'vitest';
import type { SeatingChartConfig } from '@/types';
import { detachPlan } from './seatingPlans';

describe('detachPlan', () => {
  it('saves the live seats into the plan before detaching', () => {
    const cfg: SeatingChartConfig = {
      furniture: [],
      gridSize: 20,
      assignments: { s1: 'd2' },
      savedPlans: [{ id: 'p1', name: 'A', assignments: { s1: 'd1' } }],
      activePlanId: 'p1',
    };
    expect(detachPlan(cfg)).toEqual({
      savedPlans: [{ id: 'p1', name: 'A', assignments: { s1: 'd2' } }],
      activePlanId: null,
    });
  });
});

describe('custom rosters', () => {
  it('never snapshots name-keyed seats into a plan', () => {
    const cfg: SeatingChartConfig = {
      furniture: [],
      gridSize: 20,
      rosterMode: 'custom',
      assignments: { 'Ana Ba': 'd1' },
      savedPlans: [{ id: 'p1', name: 'A', assignments: { s1: 'd2' } }],
      activePlanId: 'p1',
    };
    expect(detachPlan(cfg).savedPlans).toEqual(cfg.savedPlans);
  });
});
