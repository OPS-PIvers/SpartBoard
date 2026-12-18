import { defineFixtures } from './types';

const configured = (activeDayNumber: number) => ({
  auth: { selectedBuildings: ['high'], userGradeLevels: ['9-12' as const] },
  firestoreDocs: {
    'feature_permissions/first-5': {
      config: { activeDayNumber, referenceDate: '2026-09-01' },
    },
  },
  config: {},
});

export const first5Fixtures = defineFixtures<'first-5'>({
  empty: { config: {} },
  typical: configured(10),
  stress: configured(179),
});
