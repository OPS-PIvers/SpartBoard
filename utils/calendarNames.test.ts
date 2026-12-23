import { describe, expect, it, vi } from 'vitest';
import { getCalendarNames, rememberCalendarName } from '@/utils/calendarNames';

const session = vi.hoisted((): { currentUser: { uid: string } | null } => ({
  currentUser: { uid: 'teacher-1' },
}));
vi.mock('@/config/firebase', () => ({ auth: session }));

describe('calendar names', () => {
  it('drops the names when the signed-in account changes', () => {
    rememberCalendarName('cal-a', 'Homeroom');
    expect(getCalendarNames()).toEqual({ 'cal-a': 'Homeroom' });

    session.currentUser = { uid: 'teacher-2' };
    expect(getCalendarNames()).toEqual({});

    session.currentUser = null;
    rememberCalendarName('cal-b', 'Science');
    session.currentUser = { uid: 'teacher-1' };
    expect(getCalendarNames()).toEqual({});
  });
});
