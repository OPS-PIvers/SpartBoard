import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { ToolMetadata, WidgetData, GlobalStyle } from '@/types';

vi.mock('@dnd-kit/sortable', () => ({
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    transform: null,
    transition: undefined,
    isDragging: false,
  }),
}));
vi.mock('@dnd-kit/utilities', () => ({
  CSS: { Translate: { toString: () => undefined } },
}));
vi.mock('@/context/dashboardCanvasStore', () => ({
  useGlobalStyle: () => ({
    fontFamily: 'sans',
    dockTextColor: '#ffffff',
    dockTextShadow: false,
  }),
}));

import { ToolDockItem } from '@/components/layout/dock/ToolDockItem';

afterEach(cleanup);

const tool: ToolMetadata = {
  type: 'time-tool',
  icon: () => null,
  label: 'Timer',
  color: 'bg-blue-500',
};

const globalStyle = {} as GlobalStyle;

const makeMinimizedWidget = (id: string): WidgetData =>
  ({
    id,
    type: 'time-tool',
    x: 0,
    y: 0,
    w: 300,
    h: 200,
    z: 1,
    flipped: false,
    minimized: true,
    config: {},
  }) as unknown as WidgetData;

function renderPopover(): void {
  render(
    <ToolDockItem
      tool={tool}
      minimizedWidgets={[makeMinimizedWidget('w1')]}
      onAdd={vi.fn()}
      onRestore={vi.fn()}
      onDelete={vi.fn()}
      onDeleteAll={vi.fn()}
      onRemoveFromDock={vi.fn()}
      isEditMode={false}
      onLongPress={vi.fn()}
      globalStyle={globalStyle}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /timer/i }));
}

describe('ToolDockItem — restore popover Escape dismissal', () => {
  it('closes the popover when Escape is pressed', () => {
    renderPopover();
    expect(screen.getByText('Restorable')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape', bubbles: true });

    expect(screen.queryByText('Restorable')).not.toBeInTheDocument();
  });

  it('restores keyboard focus to the dock button after Escape closes the popover', () => {
    renderPopover();
    const button = document.querySelector('[data-tool-id="time-tool"]');
    expect(screen.getByText('Restorable')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape', bubbles: true });

    expect(document.activeElement).toBe(button);
  });

  it('does not leak the Escape keydown to window-level listeners (would otherwise let DashboardView minimize an unrelated widget)', () => {
    renderPopover();
    expect(screen.getByText('Restorable')).toBeInTheDocument();

    const windowKeydownSpy = vi.fn();
    window.addEventListener('keydown', windowKeydownSpy);

    try {
      fireEvent.keyDown(document, { key: 'Escape', bubbles: true });
      expect(windowKeydownSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }
  });
});

describe('ToolDockItem restore list names', () => {
  const show = (customLabel?: string, customTitle?: string) => {
    render(
      <ToolDockItem
        tool={{ ...tool, type: 'lunchCount', label: 'Lunch' }}
        customLabel={customLabel}
        minimizedWidgets={[
          {
            ...makeMinimizedWidget('w1'),
            type: 'lunchCount',
            customTitle,
          },
        ]}
        onAdd={vi.fn()}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
        onDeleteAll={vi.fn()}
        onRemoveFromDock={vi.fn()}
        isEditMode={false}
        onLongPress={vi.fn()}
        globalStyle={globalStyle}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(customLabel ?? 'Lunch') })
    );
    return document.querySelector('[data-tour^="dock.minimized-restore"]')
      ?.textContent;
  };

  it('uses the Dock name, then the admin name, then the teacher title', () => {
    expect(show()).toBe('Lunch');
    cleanup();
    expect(show('Cafeteria')).toBe('Cafeteria');
    cleanup();
    expect(show('Cafeteria', 'Our lunch')).toBe('Our lunch');
  });
});
