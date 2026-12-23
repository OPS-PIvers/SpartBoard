import { defineFixtures } from './types';

export const bloomsTaxonomyFixtures = defineFixtures<'blooms-taxonomy'>({
  empty: { config: {} },
  typical: { config: {} },
  stress: { config: {} },
});
