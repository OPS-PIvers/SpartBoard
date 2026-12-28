export const formatEpochDate = (epoch: number | null | undefined): string => {
  if (!epoch) return '—';
  return new Date(epoch).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

export const formatRelativeEpoch = (
  epoch: number | null | undefined,
  now: number = Date.now()
): string => {
  if (!epoch) return 'Never';
  const diff = now - epoch;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return 'Just now';
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  return formatEpochDate(epoch);
};
