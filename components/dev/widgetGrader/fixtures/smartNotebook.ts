import { defineFixtures } from './types';
import { STRESS } from './stress';

export const smartNotebookFixtures = defineFixtures<'smartNotebook'>({
  empty: { config: {} },
  typical: { config: { libraryDisplayMode: 'cards' } },
  stress: {
    customTitle: STRESS.title,
    config: { libraryDisplayMode: 'list', storageLimitMb: 5 },
  },
});
