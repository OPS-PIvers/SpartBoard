import { getLocalIsoDate } from '@/utils/localDate';
export interface StudentTime {
  from: number;
  until: number;
}

export function formatStudentTimeStart(from: number): string {
  const d = new Date(from);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export function formatStudentTime(time: StudentTime): string {
  const from = new Date(time.from);
  const until = new Date(time.until);
  const day = (d: Date) =>
    d.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  const clock = (d: Date) =>
    d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const sameDay = day(from) === day(until);
  return `${day(from)}, ${clock(from)} to ${sameDay ? '' : `${day(until)}, `}${clock(until)}`;
}

const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export const timeFields = (ms: number) => {
  const d = new Date(ms);
  return { day: getLocalIsoDate(d), time: hhmm(d) };
};
