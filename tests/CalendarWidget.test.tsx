import { render, screen } from '@testing-library/react';
import { CalendarWidget } from '@/components/widgets/Calendar/Widget';
import { expect, test, vi, describe, beforeEach, afterEach } from 'vitest';
import { WidgetData, DEFAULT_GLOBAL_STYLE } from '@/types';

vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({
    addWidget: vi.fn(),
  }),
  useGlobalStyle: () => DEFAULT_GLOBAL_STYLE,
}));

vi.mock('@/hooks/useFeaturePermissions', () => ({
  useFeaturePermissions: () => ({
    subscribeToPermission: vi.fn(),
  }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    selectedBuildings: [],
    ensureGoogleScope: vi.fn().mockResolvedValue(null),
    canAccessFeature: () => false,
  }),
}));

describe('CalendarWidget handleStartTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-06-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('Renders timer button when there is an event in the future', () => {
    const now = new Date();
    const future = new Date(now.getTime() + 10 * 60000);

    const todayStr = now.toISOString().split('T')[0];
    const timeStr = `${future.getHours()}:${future.getMinutes().toString().padStart(2, '0')}`;

    const widget: WidgetData = {
      id: 'test-cal',
      type: 'calendar',
      x: 0,
      y: 0,
      w: 400,
      h: 400,
      z: 1,
      flipped: false,
      config: {
        events: [
          {
            date: todayStr,
            time: timeStr,
            title: 'Future Event',
          },
        ],
      },
    };

    render(<CalendarWidget widget={widget} />);

    expect(screen.getByText('Future Event')).toBeInTheDocument();

    const timerBtn = screen.getByTitle('Start countdown to event');
    expect(timerBtn).toBeInTheDocument();
  });
});
