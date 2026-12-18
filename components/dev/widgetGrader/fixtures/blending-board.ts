import { defineFixtures } from './types';
import { STRESS } from './stress';

export const blendingBoardFixtures = defineFixtures<'blending-board'>({
  empty: { config: {} },
  typical: { config: {} },
  stress: { customTitle: STRESS.title, config: {} },
});
