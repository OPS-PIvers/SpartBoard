import type { ImportSource } from '@/types';

export const importSourceKey = (
  source: Pick<ImportSource, 'system' | 'kind' | 'itemId'>
): string => `${source.system}:${source.kind}:${source.itemId}`;
