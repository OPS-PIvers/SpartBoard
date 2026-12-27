import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { RemoteRandomControl } from './RemoteRandomControl';
import type { ClassRoster, RandomConfig, Student, WidgetData } from '@/types';
import { getLocalIsoDate } from '@/utils/localDate';

const dash = vi.hoisted(() => ({ value: {} }));
vi.mock('@/context/useDashboard', () => ({ useDashboard: () => dash.value }));
vi.mock('@/hooks/useRosterGroupsGate', () => ({
  useRosterGroupsGate: () => true,
}));

const student = (id: string, firstName: string): Student => ({
  id,
  firstName,
  lastName: 'Ray',
  pin: '',
});

const roster = {
  id: 'r1',
  name: 'Period 1',
  studentCount: 3,
  students: [student('a', 'Ana'), student('b', 'Bo'), student('c', 'Cy')],
} as unknown as ClassRoster;

const widget = (config: Partial<RandomConfig>): WidgetData =>
  ({
    id: 'w1',
    type: 'random',
    config: { firstNames: '', lastNames: '', mode: 'single', ...config },
  }) as unknown as WidgetData;

const withRoster = (r: ClassRoster) => {
  dash.value = {
    rosters: [r],
    activeDashboard: { id: 'd1', widgets: [], defaultRosterId: 'r1' },
    updateWidget: vi.fn(),
    updateDashboard: vi.fn(),
    addToast: vi.fn(),
  };
};

const updateWidget = vi.fn<(id: string, u: Partial<WidgetData>) => void>();
const show = (config: Partial<RandomConfig>) =>
  render(
    <RemoteRandomControl widget={widget(config)} updateWidget={updateWidget} />
  );
const written = () => updateWidget.mock.calls[0][1].config as RandomConfig;

describe('RemoteRandomControl', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    updateWidget.mockReset();
    withRoster(roster);
  });
  afterEach(() => vi.useRealTimers());

  it('picks from the class roster when the widget uses one', () => {
    show({ remainingStudents: [] });
    expect(screen.getByText('3 / 3 remaining')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pick a student' }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    const next = written();
    expect(['Ana Ray', 'Bo Ray', 'Cy Ray']).toContain(next.lastResult);
    expect(next.remainingStudents).toHaveLength(2);
    expect(next.rosterId).toBe('r1');
  });

  it('leaves out absent students and students outside the chosen group', () => {
    withRoster({
      ...roster,
      absent: { date: getLocalIsoDate(), studentIds: ['a'] },
      groups: [{ id: 'g', name: 'Reds', studentIds: ['a', 'b'] }],
    });
    show({ rosterPoolGroupId: 'g' });
    fireEvent.click(screen.getByRole('button', { name: 'Pick a student' }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(written().lastResult).toBe('Bo Ray');
  });

  it('asks the board to pick when the phone has no names for the class', () => {
    withRoster({ ...roster, students: [] });
    show({});
    fireEvent.click(screen.getByRole('button', { name: 'Pick a student' }));
    expect(Object.keys(written())).toEqual(['externalTrigger']);
  });

  it.each(['groups', 'shuffle', 'jigsaw'])(
    'asks the board to randomize in %s mode instead of writing one name',
    (mode) => {
      show({ mode, rosterMode: 'custom', firstNames: 'Ana\nBo' });
      expect(screen.queryByRole('button', { name: 'Reset pool' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Randomize' }));
      expect(Object.keys(written())).toEqual(['externalTrigger']);
    }
  );

  it('sends the board a newer trigger even when the phone clock is behind', () => {
    const later = Date.now() + 60_000;
    show({ mode: 'groups', externalTrigger: later, lastResult: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Randomize' }));
    expect(written()).toEqual({ externalTrigger: later + 1 });
  });

  it('cannot pick when nobody is in the class', () => {
    withRoster({ ...roster, students: [], studentCount: 0 });
    show({});
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Pick a student' })
        .disabled
    ).toBe(true);
  });
});
