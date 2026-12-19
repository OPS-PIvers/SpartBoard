import { defineFixtures } from './types';
import { STRESS } from './stress';

export const diceFixtures = defineFixtures<'dice'>({
  empty: { config: { count: 1 } },
  typical: { config: { count: 2, lastRoll: [4, 2] } },
  stress: {
    customTitle: STRESS.title,
    config: {
      count: 6,
      lastRoll: [6, 5, 4, 3, 2, 1],
      showTally: true,
      tally: {
        key: 'dice:6d6',
        counts: { '14': 2, '18': 5, '21': 9, '24': 6, '27': 3, '31': 1 },
      },
    },
  },
});
