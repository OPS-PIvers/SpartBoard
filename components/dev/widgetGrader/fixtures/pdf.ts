import { defineFixtures } from './types';
import { STRESS } from './stress';

export const pdfFixtures = defineFixtures<'pdf'>({
  empty: { config: {} },
  typical: { config: { activePdfId: null, activePdfName: 'Unit 4 Review' } },
  stress: {
    customTitle: STRESS.title,
    config: { activePdfId: null, activePdfName: STRESS.title },
  },
});
