import { defineFixtures } from './types';
import { STRESS } from './stress';

export const catalystFixtures = defineFixtures<'catalyst'>({
  empty: { config: {} },
  typical: { config: {} },
  stress: { customTitle: STRESS.title, config: {} },
});
