export type BucketKey = 'notStarted' | 'inProgress' | 'done';

export const BUCKETS: { key: BucketKey; label: string }[] = [
  { key: 'notStarted', label: 'Not started' },
  { key: 'inProgress', label: 'In progress' },
  { key: 'done', label: 'Done' },
];
