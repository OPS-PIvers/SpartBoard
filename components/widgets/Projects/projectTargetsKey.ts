import type { ProjectDefinition } from '@/types';

// An empty list and no list are the same tags.
export const targetsKey = (targets: ProjectDefinition['targets']): string =>
  JSON.stringify(targets?.length ? targets : null);
