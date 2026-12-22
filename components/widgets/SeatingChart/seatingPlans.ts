import type { SeatingChartConfig, SeatingPlan } from '@/types';

export const getActivePlan = (config: SeatingChartConfig): SeatingPlan | null =>
  config.savedPlans?.find((p) => p.id === config.activePlanId) ?? null;

const withActiveSnapshot = (config: SeatingChartConfig): SeatingPlan[] => {
  const plans = config.savedPlans ?? [];
  const active = getActivePlan(config);
  if (!active || config.rosterMode === 'custom') return plans;
  return plans.map((p) =>
    p.id === active.id
      ? { ...p, assignments: { ...(config.assignments ?? {}) } }
      : p
  );
};

export const detachPlan = (
  config: SeatingChartConfig
): Pick<SeatingChartConfig, 'savedPlans' | 'activePlanId'> => ({
  savedPlans: withActiveSnapshot(config),
  activePlanId: null,
});
