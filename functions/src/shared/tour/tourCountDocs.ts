const COUNTS_DOC = 'counts';
export const COUNT_SHARDS = 5;

export const countShardId = (shard: number): string => `${COUNTS_DOC}-${shard}`;

export const isCountsDocId = (id: string): boolean =>
  id === COUNTS_DOC || id.startsWith(`${COUNTS_DOC}-`);
