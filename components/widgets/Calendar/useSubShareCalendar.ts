import { useInSubShare, useShareContent } from '@/hooks/useShareContent';
import type { CalendarEvent, SubShareCalendarPayload } from '@/types';

const EMPTY_EVENTS: CalendarEvent[] = [];

export interface SubShareCalendar {
  active: boolean;
  events: CalendarEvent[];
  loading: boolean;
}

export function useSubShareCalendar(widgetId: string): SubShareCalendar {
  const inShare = useInSubShare();
  const bundled = useShareContent<SubShareCalendarPayload>(
    'calendar',
    widgetId
  );
  return {
    active: inShare,
    events: bundled.payload?.events ?? EMPTY_EVENTS,
    loading: bundled.status === 'loading',
  };
}
