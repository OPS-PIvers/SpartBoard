export const ROLLOVER_HOUR = 6;

export function stripTime(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function countWeekdaysBetween(start: Date, end: Date): number {
  const startMs = start.getTime();
  const endMs = end.getTime();
  const sign = endMs >= startMs ? 1 : -1;
  const [from, to] = sign === 1 ? [start, end] : [end, start];

  let count = 0;
  const cursor = new Date(from);
  cursor.setDate(cursor.getDate() + 1);
  while (cursor <= to) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) count++;
    cursor.setDate(cursor.getDate() + 1);
  }
  return count * sign;
}

export function computeCurrentDayNumber(
  activeDayNumber: number,
  referenceDate: string,
  now: Date = new Date()
): number {
  const ref = stripTime(new Date(referenceDate + 'T00:00:00'));

  const effective = new Date(now);
  if (effective.getHours() < ROLLOVER_HOUR) {
    effective.setDate(effective.getDate() - 1);
  }
  const today = stripTime(effective);

  return activeDayNumber + countWeekdaysBetween(ref, today);
}
