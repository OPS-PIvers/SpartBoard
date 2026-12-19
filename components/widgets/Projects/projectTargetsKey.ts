import type { ProjectDefinition } from '@/types';

export const targetsKey = (targets: ProjectDefinition['targets']): string =>
  JSON.stringify(targets?.length ? targets : null);
