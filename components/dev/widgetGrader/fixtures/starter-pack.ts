import { defineFixtures } from './types';
import { STRESS } from './stress';

export const starterPackFixtures = defineFixtures<'starter-pack'>({
  empty: { config: {} },
  typical: { config: {} },
  stress: { customTitle: STRESS.title, config: {} },
});
