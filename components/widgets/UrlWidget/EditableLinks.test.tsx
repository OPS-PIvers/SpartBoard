import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextType } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import type { Toast, UrlWidgetConfig, WidgetData } from '@/types';
import { UrlWidget } from './Widget';

const board = vi.hoisted(() => ({
  id: 'board-1',
  widgets: [] as unknown[],
  selected: true,
  readOnly: false,
  updateWidget: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({
    updateWidget: board.updateWidget,
    addToast: board.addToast,
  }),
  useDashboardCanvasStateGetter: () => () => ({
    activeDashboard: { id: board.id, widgets: board.widgets },
  }),
  useIsActiveBoardReadOnly: () => board.readOnly,
  useIsWidgetSelected: () => board.selected,
}));

const LINKS: UrlWidgetConfig['urls'] = [
  { id: 'a', url: 'https://a.example', title: 'Alpha', color: '#111111' },
  { id: 'b', url: 'https://b.example', title: 'Beta', color: '#222222' },
];

const makeWidget = (
  urls = LINKS,
  extra: Partial<WidgetData> = {}
): WidgetData => ({
  id: 'w1',
  type: 'url',
  x: 0,
  y: 0,
  w: 240,
  h: 260,
  z: 1,
  flipped: false,
  config: { urls },
  ...extra,
});

const show = (widget: WidgetData, flagOn = true) => {
  board.widgets = [widget];
  const auth = { canAccessFeature: () => flagOn } as unknown as ContextType<
    typeof AuthContext
  >;
  const tree = (w: WidgetData) => (
    <AuthContext.Provider value={auth}>
      <UrlWidget widget={w} />
    </AuthContext.Provider>
  );
  const view = render(tree(widget));
  board.updateWidget.mockImplementation(
    (_id: string, patch: { config: UrlWidgetConfig }) => {
      const next = { ...(board.widgets[0] as WidgetData), ...patch };
      board.widgets = [next];
      view.rerender(tree(next));
    }
  );
  return view;
};

const savedLinks = () =>
  ((board.widgets[0] as WidgetData).config as UrlWidgetConfig).urls;

const pencil = (name: string) =>
  screen.getByRole('button', { name: `Edit link: ${name}` });

describe('Links edited on the widget', () => {
  let open: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(board, { id: 'board-1', selected: true, readOnly: false });
    open = vi.spyOn(window, 'open').mockImplementation(() => null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows edit controls only while the widget is selected', () => {
    board.selected = false;
    show(makeWidget());
    expect(screen.queryByRole('button', { name: /Edit link/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add link' })).toBeNull();
  });

  it.each([
    ['the switch is off', {}, false, false],
    ['the widget is locked', { isLocked: true }, true, false],
    ['the board is view-only', {}, true, true],
  ])('shows no edit controls when %s', (_name, extra, flagOn, readOnly) => {
    board.readOnly = readOnly;
    show(makeWidget(LINKS, extra), flagOn);
    expect(screen.queryByRole('button', { name: /Edit link/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add link' })).toBeNull();
  });

  it('still opens a link while selected, and the pencil does not', () => {
    show(makeWidget());
    fireEvent.click(screen.getByRole('button', { name: 'Open Alpha' }));
    expect(open).toHaveBeenCalledTimes(1);
    fireEvent.click(pencil('Alpha'));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Edit link' })).toBeVisible();
  });

  it('saves an edit with Enter and keeps the look of the link', () => {
    show(makeWidget());
    fireEvent.click(pencil('Alpha'));
    const title = screen.getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'Alpha 2' } });
    fireEvent.change(screen.getByLabelText('URL'), {
      target: { value: 'new.example' },
    });
    const form = title.closest('form');
    if (form) fireEvent.submit(form);
    expect(savedLinks()[0]).toEqual({
      id: 'a',
      url: 'https://new.example',
      title: 'Alpha 2',
      color: '#111111',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('saves on a click away and discards on Escape', () => {
    show(makeWidget());
    fireEvent.click(pencil('Alpha'));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Kept' },
    });
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    expect(savedLinks()[0].title).toBe('Kept');

    fireEvent.click(pencil('Beta'));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Dropped' },
    });
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape' });
    expect(savedLinks()[1].title).toBe('Beta');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('adds the first link from the empty widget without selecting it', () => {
    board.selected = false;
    show(makeWidget([]));
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Enter a valid URL.')).toBeVisible();
    fireEvent.change(screen.getByLabelText('URL'), {
      target: { value: 'orono.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(savedLinks()).toMatchObject([
      { url: 'https://orono.example', title: '' },
    ]);
  });

  it('floats Add link outside the widget so the links keep their places', () => {
    const frame = document.createElement('div');
    frame.setAttribute('data-draggable-window', '');
    frame.setAttribute('data-widget-id', 'w1');
    document.body.appendChild(frame);
    const view = show(makeWidget());
    const add = screen.getByRole('button', { name: 'Add link' });
    expect(view.container.contains(add)).toBe(false);
    fireEvent.click(add);
    fireEvent.change(screen.getByLabelText('URL'), {
      target: { value: 'c.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(savedLinks().map((l) => l.url)).toEqual([
      'https://a.example',
      'https://b.example',
      'https://c.example',
    ]);
    frame.remove();
  });

  it('leaves Add link out while the widget fills the screen', () => {
    show(makeWidget(LINKS, { maximized: true }));
    expect(document.querySelector('[data-tour="url.add-link"]')).toBeNull();
    expect(pencil('Alpha')).toBeVisible();
  });

  it('keeps the old URL when an edit leaves a bad one', () => {
    show(makeWidget());
    fireEvent.click(pencil('Alpha'));
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: '' } });
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    expect(savedLinks()[0].url).toBe('https://a.example');
  });

  it('deletes a link and puts it back in place with Undo', () => {
    show(makeWidget());
    fireEvent.click(pencil('Alpha'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(savedLinks().map((l) => l.id)).toEqual(['b']);
    const [message, , action] = board.addToast.mock.calls[0] as [
      string,
      string,
      NonNullable<Toast['action']>,
    ];
    expect(message).toBe('Link deleted');
    act(() => action.onClick());
    expect(savedLinks()).toEqual(LINKS);
  });

  it('does not undo onto another board', () => {
    show(makeWidget());
    fireEvent.click(pencil('Alpha'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const action = board.addToast.mock.calls[0][2] as NonNullable<
      Toast['action']
    >;
    board.id = 'board-2';
    act(() => action.onClick());
    expect(savedLinks().map((l) => l.id)).toEqual(['b']);
  });
});
