import { ScheduleItem } from '@/types';

const parseTimeForSort = (value: string | undefined): number => {
  if (!value || !value.includes(':')) return Infinity;
  const [hours, minutes] = value.split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return Infinity;
  return hours * 60 + minutes;
};

export const sortByTime = (items: ScheduleItem[]): ScheduleItem[] =>
  [...items].sort(
    (a, b) =>
      parseTimeForSort(a.startTime ?? a.time) -
      parseTimeForSort(b.startTime ?? b.time)
  );
