import { defineFixtures } from './types';
import { STRESS } from './stress';

export const carRiderProFixtures = defineFixtures<'car-rider-pro'>({
  empty: { config: {} },
  typical: { config: {} },
  stress: { customTitle: STRESS.title, config: {} },
});
