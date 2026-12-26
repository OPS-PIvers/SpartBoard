import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import { combineDateAndTime, getLocalIsoDate } from '@/utils/localDate';

export const BELLS: Record<string, [string, string]> = {
  '3': ['22:10', '23:00'],
  '4': ['23:05', '23:55'],
};

export const PERIOD_ACCESS: AssignPeriodAccessContext = {
  bellOptions: [],
  bellWindow: (roster, date) => {
    const bell = roster.bellPeriod && BELLS[roster.bellPeriod.periodId];
    if (!bell) return null;
    const day = getLocalIsoDate(date);
    const openAt = combineDateAndTime(day, bell[0]);
    const closeAt = combineDateAndTime(day, bell[1]);
    return openAt != null && closeAt != null ? { openAt, closeAt } : null;
  },
  onTagRoster: () => undefined,
};

export const EMPTY_PERIOD_ACCESS: AssignPeriodAccessContext = {
  bellOptions: [],
  bellWindow: () => null,
  onTagRoster: () => undefined,
};
