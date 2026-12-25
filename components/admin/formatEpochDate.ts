export const formatEpochDate = (epoch: number | null | undefined): string => {
  if (!epoch) return '—';
  return new Date(epoch).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};
