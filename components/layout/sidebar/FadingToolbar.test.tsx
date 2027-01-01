import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDashboardCanvasStore,
  DashboardCanvasStoreContext,
} from '@/context/dashboardCanvasStore';
import { setTourRunning } from '@/components/tours/tourState';
import type { Dashboard, WidgetData } from '@/types';
import { FadingToolbar } from './FadingToolbar';

const io = vi.hoisted(() => ({
  fire: null as null | ((id: string, isIntersecting: boolean) => void),
  observed: new Set<Element>(),
}));

class FakeIntersectionObserver {
  constructor(callback: IntersectionObserverCallback) {
    io.observed = new Set();
    io.fire = (id, isIntersecting) => {
      const target = [...io.observed].find(
        (el) => (el as HTMLElement).dataset.widgetId === id
      );
      if (!target) throw new Error(`${id} is not observed`);
      callback(
        [{ target, isIntersecting } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver
      );
    };
  }
  observe = (el: Element) => io.observed.add(el);
  unobserve = (el: Element) => io.observed.delete(el);
  disconnect = () => io.observed.clear();
}

class FakeResizeObserver {
  observe = vi.fn();
  disconnect = vi.fn();
}

const widget = (id: string, minimized = false) =>
  ({ id, type: 'clock', minimized }) as unknown as WidgetData;

const storeWith = (widgets: WidgetData[]) =>
  createDashboardCanvasStore({
    activeDashboard: { id: 'b1', widgets } as unknown as Dashboard,
    selectedWidgetId: null,
    selectedWidgetIds: [],
    groupBuildMode: false,
    zoom: 1,
    isActiveBoardReadOnly: false,
  });

const ui = (annotationActive = false, widgets = [widget('a'), widget('b')]) => (
  <DashboardCanvasStoreContext value={storeWith(widgets)}>
    <div data-board-id="b1">
      {widgets.map((w) => (
        <div key={w.id} data-widget-id={w.id} />
      ))}
    </div>
    <FadingToolbar annotationActive={annotationActive}>
      <button type="button">Open Menu</button>
    </FadingToolbar>
  </DashboardCanvasStoreContext>
);

const toolbar = () => document.querySelector('[data-floating-toolbar]');
const isAway = () => toolbar()?.getAttribute('data-faded') === 'true';
const cover = (id: string, on = true) => {
  act(() => {
    io.fire?.(id, on);
  });
};
const tab = () => screen.getByRole('button', { name: /show ?toolbar/i });
const tapTab = () => fireEvent.click(tab(), { detail: 1 });
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const mouse = { pointerType: 'mouse' };

describe('FadingToolbar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });
  afterEach(() => {
    act(() => setTourRunning(false));
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('fades while any widget is under it and returns when all are clear', () => {
    render(ui());
    expect(isAway()).toBe(false);
    cover('a');
    cover('b');
    expect(isAway()).toBe(true);
    cover('a', false);
    expect(isAway()).toBe(true);
    cover('b', false);
    expect(isAway()).toBe(false);
  });

  it('ignores minimized widgets', () => {
    render(ui(false, [widget('a', true), widget('b')]));
    expect(io.observed.size).toBe(1);
  });

  it('comes back on a tap and fades again after eight idle seconds', () => {
    render(ui());
    cover('a');
    tapTab();
    expect(isAway()).toBe(false);
    wait(7900);
    expect(isAway()).toBe(false);
    wait(200);
    expect(isAway()).toBe(true);
  });

  it('restarts the countdown when a finger uses the toolbar', () => {
    render(ui());
    cover('a');
    tapTab();
    wait(7000);
    fireEvent.pointerDown(screen.getByText('Open Menu'), {
      pointerType: 'touch',
    });
    wait(7000);
    expect(isAway()).toBe(false);
    wait(1100);
    expect(isAway()).toBe(true);
  });

  it('stays while the mouse is on it and fades after it leaves', () => {
    render(ui());
    cover('a');
    fireEvent.pointerEnter(tab(), mouse);
    wait(10000);
    expect(isAway()).toBe(false);
    fireEvent.pointerLeave(toolbar()?.parentElement as Element, mouse);
    wait(1100);
    expect(isAway()).toBe(true);
  });

  it('fades at once when the teacher presses the board', () => {
    render(ui());
    cover('a');
    tapTab();
    fireEvent.pointerDown(document.body, { pointerType: 'touch' });
    expect(isAway()).toBe(true);
  });

  it('leaves no invisible tap blocker once the toolbar is back', () => {
    render(ui());
    cover('a');
    const edgeTab = tab();
    expect(edgeTab).toHaveClass('pointer-events-auto');
    tapTab();
    expect(edgeTab).toHaveClass('pointer-events-none');
    wait(8100);
    fireEvent.pointerEnter(edgeTab, mouse);
    expect(isAway()).toBe(false);
    expect(edgeTab).toHaveClass('pointer-events-auto');
  });

  it('shows itself when a faded button takes keyboard focus', () => {
    render(ui());
    cover('a');
    const menu = screen.getByText('Open Menu');
    act(() => menu.focus());
    expect(menu).toHaveFocus();
    expect(isAway()).toBe(false);
    wait(10000);
    expect(isAway()).toBe(false);
    act(() => menu.blur());
    wait(8100);
    expect(isAway()).toBe(true);
  });

  it('stays in view while annotating or during a live tour', () => {
    const { rerender } = render(ui(true));
    cover('a');
    expect(isAway()).toBe(false);
    rerender(ui(false));
    cover('a');
    expect(isAway()).toBe(true);
    act(() => setTourRunning(true));
    expect(isAway()).toBe(false);
  });
});
