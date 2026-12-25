/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { describe, it, expect, vi, beforeEach, afterEach, Mock } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from '@testing-library/react';
import { ScheduleWidget } from './Schedule';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useFeaturePermissions } from '@/hooks/useFeaturePermissions';
import { WidgetData, ScheduleConfig, DEFAULT_GLOBAL_STYLE } from '@/types';

vi.mock('@/context/useDashboard');
vi.mock('@/context/dashboardCanvasStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/dashboardCanvasStore')>()),
  ...(await import('@/tests/testHelpers/idleCanvasStore')).idleCanvasStore,
}));
vi.mock('@/context/useAuth');
vi.mock('@/hooks/useFeaturePermissions');

const { mockGetTodayStr, defaultGetTodayStr } = vi.hoisted(() => ({
  mockGetTodayStr: vi.fn<() => string>(),
  defaultGetTodayStr: { current: (): string => '' },
}));

vi.mock('@/components/widgets/Schedule/utils', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@/components/widgets/Schedule/utils')
    >();
  defaultGetTodayStr.current = actual.getTodayStr;
  mockGetTodayStr.mockImplementation(actual.getTodayStr);
  return {
    ...actual,
    getTodayStr: mockGetTodayStr,
  };
});

Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
  configurable: true,
  writable: true,
  value: vi.fn(),
});

Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
  configurable: true,
  writable: true,
  value: vi.fn(),
});

vi.mock('lucide-react', () => ({
  CalendarDays: () => <div>CalendarDays Icon</div>,
  Circle: () => <div data-testid="circle-icon" />,
  CheckCircle2: () => <div data-testid="check-icon" />,
  Type: () => <div>Type Icon</div>,
  Clock: () => <div>Clock Icon</div>,
  AlertTriangle: () => <div>Alert Icon</div>,
  Plus: () => <div>Plus Icon</div>,
  Timer: () => <div>Timer Icon</div>,
  Palette: () => <div>Palette Icon</div>,
  Trash2: () => <div>Trash Icon</div>,
  Pencil: () => <div>Pencil Icon</div>,
  X: () => <div>X Icon</div>,
  Save: () => <div>Save Icon</div>,
  GripVertical: () => <div>Grip Icon</div>,
  Settings2: () => <div>Settings2 Icon</div>,
  Calendar: () => <div>Calendar Icon</div>,
  LayoutGrid: () => <div>LayoutGrid Icon</div>,
  ChevronRight: () => <div>ChevronRight Icon</div>,
  ChevronDown: () => <div>ChevronDown Icon</div>,
  Copy: () => <div>Copy Icon</div>,
  Link: () => <div>Link Icon</div>,
  ArrowUpDown: () => <div>ArrowUpDown Icon</div>,
  CalendarPlus: () => <div>CalendarPlus Icon</div>,
  FolderPlus: () => <div>FolderPlus Icon</div>,
  Ban: () => <div>Ban Icon</div>,
}));

const mockUpdateWidget = vi.fn();
const mockAddWidget = vi.fn();
const mockAddToast =
  vi.fn<
    (
      message: string,
      type?: string,
      action?: { label: string; onClick: () => void }
    ) => void
  >();

const mockDashboardContext = {
  activeDashboard: {
    globalStyle: DEFAULT_GLOBAL_STYLE,
    widgets: [],
  },
  updateWidget: mockUpdateWidget,
  addWidget: mockAddWidget,
  addToast: mockAddToast,
};

describe('ScheduleWidget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (useDashboard as unknown as Mock).mockReturnValue(mockDashboardContext);
    (useAuth as unknown as Mock).mockReturnValue({
      profile: { selectedBuildings: ['b1'] },
      canAccessFeature: () => false,
    });
    (useFeaturePermissions as unknown as Mock).mockReturnValue({
      subscribeToPermission: vi.fn((_type, cb) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        cb({ config: { blockedDates: [], buildingDefaults: {} } });
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        return () => {};
      }),
    });
    mockUpdateWidget.mockClear();
    mockAddWidget.mockClear();
    mockGetTodayStr.mockReset();
    mockGetTodayStr.mockImplementation(defaultGetTodayStr.current);
  });

  afterEach(() => {
    vi.clearAllTimers();
    cleanup();
    vi.useRealTimers();
  });

  const createWidget = (config: Partial<ScheduleConfig> = {}): WidgetData => {
    return {
      id: 'schedule-1',
      type: 'schedule',
      x: 0,
      y: 0,
      w: 300,
      h: 400,
      z: 1,
      flipped: false,
      config: {
        items: [
          { time: '08:00', task: 'Math', done: false },
          { time: '09:00', task: 'Reading', done: false },
          { time: '10:00', task: 'Recess', done: false },
        ],
        ...config,
      },
    };
  };

  it('renders schedule items', () => {
    render(<ScheduleWidget widget={createWidget()} />);
    expect(screen.getByText('Math')).toBeInTheDocument();
    expect(screen.getByText('8:00 AM')).toBeInTheDocument();
    expect(screen.getByText('Reading')).toBeInTheDocument();
  });

  it('tags the start-timer button so tours can find the active row', () => {
    const date = new Date();
    date.setHours(8, 30, 0, 0);
    vi.setSystemTime(date);
    const { container } = render(
      <ScheduleWidget
        widget={createWidget({
          items: [
            { time: '08:00', endTime: '09:00', task: 'Math', done: false },
            { time: '09:00', endTime: '10:00', task: 'Reading', done: false },
          ],
        })}
      />
    );
    const tagged = Array.from(
      container.querySelectorAll('[data-tour="schedule.start-timer"]')
    ).map((el) => el.getAttribute('data-tour-field'));
    expect(tagged).toEqual(['active', 'row-2']);
  });

  describe('expanded current event', () => {
    const setTimeTo = (h: number, m: number) => {
      const date = new Date();
      date.setHours(h, m, 0, 0);
      vi.setSystemTime(date);
    };

    it('wraps the active item title and truncates every other row', () => {
      setTimeTo(8, 30);
      render(<ScheduleWidget widget={createWidget()} />);

      expect(screen.getByText('Math')).toHaveClass('wrap-break-word');
      expect(screen.getByText('Math')).not.toHaveClass('truncate');
      expect(screen.getByText('Reading')).toHaveClass('truncate');
      expect(screen.getByText('Recess')).toHaveClass('truncate');
    });

    it('caps the expanded row height so a long title cannot fill the widget', () => {
      setTimeTo(8, 30);
      render(<ScheduleWidget widget={createWidget()} />);

      expect(screen.getByText('Math').style.maxHeight).toBe('40cqh');
      expect(screen.getByText('Reading').style.maxHeight).toBe('');
    });

    it('moves focus to the next not-done item when the active one is checked off', () => {
      setTimeTo(8, 30);
      const widget = createWidget({
        items: [
          { time: '08:00', task: 'Math', done: true },
          { time: '09:00', task: 'Reading', done: false },
          { time: '10:00', task: 'Recess', done: false },
        ],
      });
      render(<ScheduleWidget widget={widget} />);

      expect(screen.getByText('Math')).toHaveClass('truncate');
      expect(screen.getByText('Reading')).toHaveClass('wrap-break-word');
    });

    it('expands the first upcoming item before the school day starts', () => {
      setTimeTo(7, 0);
      render(<ScheduleWidget widget={createWidget()} />);

      expect(screen.getByText('Math')).toHaveClass('wrap-break-word');
      expect(screen.getByText('Reading')).toHaveClass('truncate');
    });

    it('expands nothing once every item is done', () => {
      setTimeTo(8, 30);
      const widget = createWidget({
        items: [
          { time: '08:00', task: 'Math', done: true },
          { time: '09:00', task: 'Reading', done: true },
        ],
      });
      render(<ScheduleWidget widget={widget} />);

      expect(screen.getByText('Math')).toHaveClass('truncate');
      expect(screen.getByText('Reading')).toHaveClass('truncate');
    });

    it('truncates every row when expandActiveItem is turned off', () => {
      setTimeTo(8, 30);
      render(
        <ScheduleWidget widget={createWidget({ expandActiveItem: false })} />
      );

      expect(screen.getByText('Math')).toHaveClass('truncate');
      expect(screen.getByText('Math')).not.toHaveClass('wrap-break-word');
    });
  });

  it('renders times in 24-hour format when clock widget has format24:true', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      ...mockDashboardContext,
      activeDashboard: {
        ...mockDashboardContext.activeDashboard,
        widgets: [{ id: 'clock-1', type: 'clock', config: { format24: true } }],
      },
    });
    render(<ScheduleWidget widget={createWidget()} />);
    expect(screen.getByText('08:00')).toBeInTheDocument();
  });

  it('shows countdown for a timer-mode item chained after a preceding clock-mode item', () => {
    const date = new Date();
    date.setHours(8, 30, 0, 0);
    vi.setSystemTime(date);

    const widget = createWidget({
      items: [
        {
          id: 'item-0',
          time: '07:00',
          task: 'Warmup',
          done: true,
          mode: 'clock' as const,
          startTime: '07:00',
          endTime: '08:00',
        },
        {
          id: 'item-1',
          task: 'Math',
          done: false,
          mode: 'timer' as const,
          durationSeconds: 3600,
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);

    expect(screen.getByText('30:00')).toBeInTheDocument();
  });

  it('shows a first-item timer-mode event as idle (frozen full duration)', () => {
    const date = new Date();
    date.setHours(8, 30, 0, 0);
    vi.setSystemTime(date);

    const widget = createWidget({
      items: [
        {
          id: 'item-1',
          task: 'Math',
          done: false,
          mode: 'timer' as const,
          durationSeconds: 1800, // 30 minutes
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);

    expect(screen.getByText('30:00')).toBeInTheDocument();
    expect(screen.queryByText('8:00 AM')).not.toBeInTheDocument();
  });

  it('auto-launches linked widgets exactly once when inside the time window', () => {
    const date = new Date();
    date.setHours(9, 5, 0, 0);
    vi.setSystemTime(date);

    const widget = createWidget({
      items: [
        {
          id: 'item-1',
          time: '09:00',
          task: 'Math',
          done: false,
          startTime: '09:00',
          endTime: '10:00',
          linkedWidgets: ['clock'],
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);

    expect(mockAddWidget).toHaveBeenCalledTimes(1);
    expect(mockAddWidget).toHaveBeenCalledWith('clock', expect.any(Object));

    mockAddWidget.mockClear();
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(mockAddWidget).not.toHaveBeenCalled();
  });

  it('does not launch linked widgets again after the board is reloaded', () => {
    const date = new Date();
    date.setHours(9, 5, 0, 0);
    vi.setSystemTime(date);
    const items = [
      {
        id: 'item-1',
        time: '09:00',
        task: 'Math',
        done: false,
        startTime: '09:00',
        endTime: '10:00',
        linkedWidgets: ['clock' as const],
      },
    ];
    const first = render(<ScheduleWidget widget={createWidget({ items })} />);
    expect(mockAddWidget).toHaveBeenCalledTimes(1);
    const saved = Object.assign(
      {},
      ...mockUpdateWidget.mock.calls.map(
        (call) => (call[1] as { config: Partial<ScheduleConfig> }).config
      )
    ) as Partial<ScheduleConfig>;
    first.unmount();
    mockAddWidget.mockClear();

    render(<ScheduleWidget widget={createWidget({ items, ...saved })} />);
    expect(mockAddWidget).not.toHaveBeenCalled();
  });

  it('does NOT auto-launch when current time is before item start', () => {
    const date = new Date();
    date.setHours(8, 55, 0, 0);
    vi.setSystemTime(date);

    const widget = createWidget({
      items: [
        {
          id: 'item-1',
          time: '09:00',
          task: 'Math',
          done: false,
          startTime: '09:00',
          linkedWidgets: ['clock'],
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);

    expect(mockAddWidget).not.toHaveBeenCalled();
  });

  it('REGRESSION: re-launches linked widgets when getTodayStr advances even if UTC date is unchanged', () => {
    vi.setSystemTime(new Date('2024-01-15T08:05:00Z'));
    mockGetTodayStr.mockReturnValue('2024-01-15');

    const widget = createWidget({
      items: [
        {
          id: 'link-item',
          task: 'Morning Event',
          done: false,
          startTime: '08:00', // window: 08:00–09:00 UTC (active at 08:05)
          endTime: '09:00',
          linkedWidgets: ['clock'],
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);

    expect(mockAddWidget).toHaveBeenCalledTimes(1);
    mockAddWidget.mockClear();

    vi.setSystemTime(new Date('2024-01-15T08:15:00Z'));
    mockGetTodayStr.mockReturnValue('2024-01-16');

    act(() => {
      vi.advanceTimersByTime(10000);
    });

    expect(mockAddWidget).toHaveBeenCalledTimes(1);
    expect(mockAddWidget).toHaveBeenCalledWith('clock', expect.any(Object));
  });

  it('toggles item status on click', () => {
    const widget = createWidget();
    render(<ScheduleWidget widget={widget} />);

    const mathItem = screen.getByText('Math').closest('button');
    if (!mathItem) throw new Error('Math item not found');
    fireEvent.click(mathItem);

    const updateCall = mockUpdateWidget.mock.calls[0];
    const newConfig = (updateCall[1] as { config: ScheduleConfig }).config;

    expect(mockUpdateWidget).toHaveBeenCalledWith('schedule-1', {
      config: expect.any(Object),
    });
    expect(newConfig.items[0].done).toBe(true);
  });

  it('applies font family from config', () => {
    const widget = createWidget({ fontFamily: 'mono' });
    const { container } = render(<ScheduleWidget widget={widget} />);

    const contentDiv = container.querySelector('.font-mono');
    expect(contentDiv).toBeInTheDocument();
  });

  it('auto-progresses items even without a clock widget', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      ...mockDashboardContext,
      activeDashboard: {
        ...mockDashboardContext.activeDashboard,
        widgets: [],
      },
    });

    const date = new Date();
    date.setHours(9, 30, 0, 0);
    vi.setSystemTime(date);

    const widget = createWidget({ autoProgress: true });
    render(<ScheduleWidget widget={widget} />);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'schedule-1',
      {
        config: expect.objectContaining({
          items: [
            expect.objectContaining({ task: 'Math', done: true }),
            expect.objectContaining({ task: 'Reading', done: false }),
            expect.objectContaining({ task: 'Recess', done: false }),
          ],
        }),
      },
      { skipHistory: true }
    );
  });

  it('marks all items as done when time is past the last item', () => {
    const date = new Date();
    date.setHours(11, 30, 0, 0);
    vi.setSystemTime(date);

    const widget = createWidget({ autoProgress: true });
    render(<ScheduleWidget widget={widget} />);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'schedule-1',
      {
        config: expect.objectContaining({
          items: [
            expect.objectContaining({ task: 'Math', done: true }),
            expect.objectContaining({ task: 'Reading', done: true }),
            expect.objectContaining({ task: 'Recess', done: true }),
          ],
        }),
      },
      { skipHistory: true }
    );
  });

  describe('autoScroll', () => {
    it('rows never use calc() height (flex layout always used)', () => {
      const widgetTrue = createWidget({ autoScroll: true });
      const { container: containerTrue } = render(
        <ScheduleWidget widget={widgetTrue} />
      );
      const rowsTrue = containerTrue.querySelectorAll(
        '[style*="height: calc"]'
      );
      expect(rowsTrue.length).toBe(0);

      cleanup();

      const widgetFalse = createWidget({ autoScroll: false });
      const { container: containerFalse } = render(
        <ScheduleWidget widget={widgetFalse} />
      );
      const rowsFalse = containerFalse.querySelectorAll(
        '[style*="height: calc"]'
      );
      expect(rowsFalse.length).toBe(0);
    });

    it('highlights the currently active item with "Now" badge', () => {
      const date = new Date();
      date.setHours(9, 15, 0, 0);
      vi.setSystemTime(date);

      const widget = createWidget({
        items: [
          { time: '08:00', task: 'Math', done: true },
          { time: '09:00', task: 'Reading', done: false },
          { time: '10:00', task: 'Recess', done: false },
        ],
      });
      render(<ScheduleWidget widget={widget} />);

      expect(screen.getByText(/now/i)).toBeInTheDocument();
      const readingItem = screen.getByText('Reading').closest('.relative');
      expect(readingItem).toHaveTextContent(/now/i);
    });
    it('calls scrollTo when an item is currently active and autoScroll is on', () => {
      const date = new Date();
      date.setHours(9, 15, 0, 0);
      vi.setSystemTime(date);

      const scrollToSpy = vi.spyOn(HTMLElement.prototype, 'scrollTo');

      const widget = createWidget({ autoScroll: true });
      render(<ScheduleWidget widget={widget} />);

      expect(scrollToSpy).toHaveBeenCalled();
      scrollToSpy.mockRestore();
    });

    it('does not call scrollTo when autoScroll is disabled', () => {
      const date = new Date();
      date.setHours(9, 15, 0, 0);
      vi.setSystemTime(date);

      const scrollToSpy = vi.spyOn(HTMLElement.prototype, 'scrollTo');

      const widget = createWidget({ autoScroll: false });
      render(<ScheduleWidget widget={widget} />);

      expect(scrollToSpy).not.toHaveBeenCalled();
      scrollToSpy.mockRestore();
    });

    it('identifies the active item correctly when items are in non-chronological array order', () => {
      const date = new Date();
      date.setHours(9, 30, 0, 0);
      vi.setSystemTime(date);

      const scrollToSpy = vi.spyOn(HTMLElement.prototype, 'scrollTo');

      const widget = createWidget({
        autoScroll: true,
        items: [
          {
            id: '3',
            time: '10:00',
            startTime: '10:00',
            task: 'Recess',
            done: false,
            mode: 'clock' as const,
            linkedWidgets: [],
          },
          {
            id: '2',
            time: '09:00',
            startTime: '09:00',
            task: 'Reading',
            done: false,
            mode: 'clock' as const,
            linkedWidgets: [],
          },
          {
            id: '1',
            time: '08:00',
            startTime: '08:00',
            task: 'Math',
            done: false,
            mode: 'clock' as const,
            linkedWidgets: [],
          },
        ],
      });
      render(<ScheduleWidget widget={widget} />);

      expect(scrollToSpy).toHaveBeenCalledWith(
        expect.objectContaining({ behavior: 'smooth' })
      );
      scrollToSpy.mockRestore();
    });
  });

  describe('viewMode', () => {
    it('does not use calc() row height (always flex)', () => {
      const widget = createWidget({});
      const { container } = render(<ScheduleWidget widget={widget} />);
      const rows = container.querySelectorAll('[style*="height: calc"]');
      expect(rows.length).toBe(0);
    });

    it('calls scrollTo when autoScroll is enabled and an item is active', () => {
      const date = new Date();
      date.setHours(9, 15, 0, 0);
      vi.setSystemTime(date);

      const scrollToSpy = vi.spyOn(HTMLElement.prototype, 'scrollTo');
      const widget = createWidget({ autoScroll: true });
      render(<ScheduleWidget widget={widget} />);

      expect(scrollToSpy).toHaveBeenCalled();
      scrollToSpy.mockRestore();
    });
  });

  it('renders the schedule matching the current day', () => {
    const monday = new Date(2023, 0, 2);
    vi.setSystemTime(monday);

    const widget = {
      id: 'schedule-1',
      type: 'schedule',
      config: {
        schedules: [
          {
            id: 's1',
            name: 'Monday Schedule',
            items: [{ time: '09:00', task: 'Math', done: false }],
            days: [1], // Monday
          },
          {
            id: 's2',
            name: 'Tuesday Schedule',
            items: [{ time: '09:00', task: 'Science', done: false }],
            days: [2], // Tuesday
          },
        ],
      },
    } as unknown as WidgetData;

    const { rerender } = render(<ScheduleWidget widget={widget} />);
    expect(screen.getByText('Math')).toBeInTheDocument();
    expect(screen.queryByText('Science')).not.toBeInTheDocument();

    const tuesday = new Date(2023, 0, 3);
    vi.setSystemTime(tuesday);
    rerender(<ScheduleWidget widget={widget} />);
    expect(screen.getByText('Science')).toBeInTheDocument();
    expect(screen.queryByText('Math')).not.toBeInTheDocument();
  });

  it('renders nothing if no schedule matches the current day (when multiple exist)', () => {
    const sunday = new Date(2023, 0, 1);
    vi.setSystemTime(sunday);

    const widget = {
      id: 'schedule-1',
      type: 'schedule',
      config: {
        schedules: [
          {
            id: 's1',
            name: 'Monday Schedule',
            items: [{ time: '09:00', task: 'Math', done: false }],
            days: [1],
          },
          {
            id: 's2',
            name: 'Tuesday Schedule',
            items: [{ time: '09:00', task: 'Science', done: false }],
            days: [2],
          },
        ],
      },
    } as unknown as WidgetData;

    render(<ScheduleWidget widget={widget} />);
    expect(screen.queryByText('Math')).not.toBeInTheDocument();
    expect(screen.queryByText('Science')).not.toBeInTheDocument();
    expect(screen.getByText('No schedule yet')).toBeInTheDocument();
  });
});

describe('one-off schedule items', () => {
  const createWidget = (config: Partial<ScheduleConfig> = {}): WidgetData => {
    return {
      id: 'schedule-1',
      type: 'schedule',
      config: {
        items: [],
        ...config,
      },
    } as WidgetData;
  };

  it('hides a one-off item with a future date', () => {
    vi.setSystemTime(new Date('2026-03-21T10:00:00'));
    const widget = createWidget({
      items: [
        { id: 'r1', time: '08:00', task: 'Daily Class', done: false },
        {
          id: 'o1',
          time: '09:00',
          task: 'Future Event',
          done: false,
          oneOffDate: '2026-03-25',
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);
    expect(screen.getByText('Daily Class')).toBeInTheDocument();
    expect(screen.queryByText('Future Event')).not.toBeInTheDocument();
  });

  it('hides a one-off item with an expired (past) date', () => {
    vi.setSystemTime(new Date('2026-03-21T10:00:00'));
    const widget = createWidget({
      items: [
        { id: 'r1', time: '08:00', task: 'Daily Class', done: false },
        {
          id: 'o1',
          time: '09:00',
          task: 'Past Event',
          done: false,
          oneOffDate: '2026-03-20',
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);
    expect(screen.getByText('Daily Class')).toBeInTheDocument();
    expect(screen.queryByText('Past Event')).not.toBeInTheDocument();
  });

  it('displays a one-off item when its date matches today', () => {
    vi.setSystemTime(new Date('2026-03-21T10:00:00'));
    const widget = createWidget({
      items: [
        { id: 'r1', time: '08:00', task: 'Daily Class', done: false },
        {
          id: 'o1',
          time: '09:00',
          task: "Today's Special",
          done: false,
          oneOffDate: '2026-03-21',
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);
    expect(screen.getByText('Daily Class')).toBeInTheDocument();
    expect(screen.getByText("Today's Special")).toBeInTheDocument();
  });

  it('preserves hidden one-off items when toggling a visible item done', () => {
    vi.setSystemTime(new Date('2026-03-21T10:00:00'));
    const widget = createWidget({
      items: [
        {
          id: 'r1',
          time: '08:00',
          startTime: '08:00',
          task: 'Daily Class',
          done: false,
          mode: 'clock' as const,
          linkedWidgets: [],
        },
        {
          id: 'o1',
          time: '09:00',
          task: 'Future Event',
          done: false,
          oneOffDate: '2026-03-25',
        },
      ],
    });
    render(<ScheduleWidget widget={widget} />);

    const circles = screen.getAllByTestId('circle-icon');
    fireEvent.click(circles[0]);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'schedule-1',
      expect.objectContaining({
        config: expect.objectContaining({
          items: expect.arrayContaining([
            expect.objectContaining({ id: 'r1' }),
            expect.objectContaining({ id: 'o1', oneOffDate: '2026-03-25' }),
          ]),
        }),
      })
    );
  });
});
