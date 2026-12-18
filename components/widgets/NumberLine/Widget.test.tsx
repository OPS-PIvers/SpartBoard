import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { NumberLineWidget } from './Widget';
import { WidgetData } from '@/types';
import * as DashboardCanvasStore from '@/context/dashboardCanvasStore';

class ResizeObserverMock {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
vi.stubGlobal('ResizeObserver', ResizeObserverMock);

const baseWidget: WidgetData = {
  id: 'test-widget-1',
  type: 'numberLine',
  x: 0,
  y: 0,
  w: 700,
  h: 200,
  z: 1,
  flipped: false,
  config: {
    min: -10,
    max: 10,
    step: 1,
    displayMode: 'integers',
    showArrows: true,
    markers: [],
    jumps: [],
  },
};

const defaultDashboardMock = {
  updateWidget: vi.fn(),
} as unknown as ReturnType<typeof DashboardCanvasStore.useDashboardActions>;

describe('NumberLineWidget', () => {
  it('renders correctly without crashing', () => {
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue(
      defaultDashboardMock
    );
    render(<NumberLineWidget widget={baseWidget} />);
    expect(
      screen.getByRole('img', { name: /Number line from -10 to 10/i })
    ).toBeInTheDocument();
  });

  it('renders endpoints correctly even if step does not perfectly align', () => {
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue(
      defaultDashboardMock
    );

    const widget: WidgetData = {
      ...baseWidget,
      config: {
        ...baseWidget.config,
        min: -10,
        max: 10,
        step: 3, // -10, -7, -4, -1, 2, 5, 8, ... and explicitly 10
        displayMode: 'integers',
        markers: [],
        jumps: [],
        showArrows: true,
      },
    };

    render(<NumberLineWidget widget={widget} />);

    expect(screen.getByText('-10')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  it('formats fractions correctly including negative numbers', () => {
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue(
      defaultDashboardMock
    );

    const widget: WidgetData = {
      ...baseWidget,
      config: {
        ...baseWidget.config,
        min: -1,
        max: 1,
        step: 0.25,
        displayMode: 'fractions',
        markers: [],
        jumps: [],
        showArrows: true,
      },
    };

    render(<NumberLineWidget widget={widget} />);

    expect(screen.getByText('1/4')).toBeInTheDocument();
    expect(screen.getByText('-1/4')).toBeInTheDocument();
    expect(screen.getByText('3/4')).toBeInTheDocument();
    expect(screen.getByText('-3/4')).toBeInTheDocument();

    expect(screen.getAllByText('1')[0]).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getAllByText('-1')[0]).toBeInTheDocument();
  });

  it('shows fraction labels for all tenths ticks when step=0.1 (floating-point epsilon guard)', () => {
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue(
      defaultDashboardMock
    );

    const widget: WidgetData = {
      ...baseWidget,
      config: {
        ...baseWidget.config,
        min: 0,
        max: 1,
        step: 0.1,
        displayMode: 'fractions',
        markers: [],
        jumps: [],
        showArrows: true,
      },
    };

    render(<NumberLineWidget widget={widget} />);

    expect(screen.getByText('3/10')).toBeInTheDocument();
    expect(screen.getByText('6/10')).toBeInTheDocument();
    expect(screen.getByText('7/10')).toBeInTheDocument();
    expect(screen.getByText('1/10')).toBeInTheDocument();
    expect(screen.getByText('5/10')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getAllByText('1')[0]).toBeInTheDocument();
  });

  it('shows clean labels in integers mode with decimal step (FP accumulation guard)', () => {
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue(
      defaultDashboardMock
    );

    const widget: WidgetData = {
      ...baseWidget,
      config: {
        ...baseWidget.config,
        min: 0,
        max: 1,
        step: 0.1,
        displayMode: 'integers',
        markers: [],
        jumps: [],
        showArrows: true,
      },
    };

    render(<NumberLineWidget widget={widget} />);

    expect(screen.getByText('0.3')).toBeInTheDocument();
    expect(screen.getByText('0.6')).toBeInTheDocument();
    expect(screen.getByText('0.7')).toBeInTheDocument();

    expect(screen.queryByText('0.30000000000000004')).not.toBeInTheDocument();
    expect(screen.queryByText('0.6000000000000001')).not.toBeInTheDocument();
    expect(screen.queryByText('0.7000000000000001')).not.toBeInTheDocument();
  });

  it('caps number of ticks if range is too large compared to step', () => {
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue(
      defaultDashboardMock
    );

    const widget: WidgetData = {
      ...baseWidget,
      config: {
        ...baseWidget.config,
        min: -100,
        max: 100,
        step: 1,
        displayMode: 'integers',
        markers: [],
        jumps: [],
        showArrows: true,
      },
    };

    render(<NumberLineWidget widget={widget} />);

    expect(screen.getByText('-100')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
  });

  it('stores a clean marker value (no FP noise) when a tick is clicked', () => {
    const updateWidgetMock = vi.fn();
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue({
      ...defaultDashboardMock,
      updateWidget: updateWidgetMock,
    });

    const widget: WidgetData = {
      ...baseWidget,
      config: {
        ...baseWidget.config,
        min: 0,
        max: 1,
        step: 0.1,
        displayMode: 'integers',
        markers: [],
        jumps: [],
        showArrows: true,
      },
    };

    const { container } = render(<NumberLineWidget widget={widget} />);

    const rects = container.querySelectorAll('rect.cursor-pointer');
    expect(rects.length).toBeGreaterThanOrEqual(11);

    fireEvent.click(rects[3]);

    expect(updateWidgetMock).toHaveBeenCalledOnce();
    const callArg = updateWidgetMock.mock.calls[0][1] as {
      config: { markers: { value: number }[] };
    };
    const storedValue = callArg.config.markers[0].value;

    expect(storedValue).toBe(0.3);
    expect(storedValue.toString()).toBe('0.3');
  });
  it('keeps stacked marker and jump labels below the top edge of the viewBox', () => {
    vi.spyOn(DashboardCanvasStore, 'useDashboardActions').mockReturnValue(
      defaultDashboardMock
    );
    const colors = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b', '#8b5cf6'];
    const widget: WidgetData = {
      ...baseWidget,
      config: {
        min: 0,
        max: 100,
        step: 10,
        displayMode: 'integers',
        showArrows: true,
        markers: colors.map((color, n) => ({
          id: `m${n}`,
          value: 50 + n,
          label: `Marker ${n}`,
          color,
        })),
        jumps: [{ id: 'j1', startValue: 0, endValue: 100, label: 'Jump' }],
      },
    };
    const { container } = render(<NumberLineWidget widget={widget} />);
    const labels = Array.from(
      container.querySelectorAll('g.pointer-events-none text')
    );
    expect(labels.length).toBe(6);
    for (const label of labels) {
      expect(Number(label.getAttribute('y'))).toBeGreaterThanOrEqual(18);
    }
  });
});
