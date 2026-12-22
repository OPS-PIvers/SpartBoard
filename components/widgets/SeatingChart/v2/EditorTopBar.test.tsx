import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorTopBar } from './EditorTopBar';
import type { SeatingEditor } from './useSeatingEditor';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    rosters: [
      { id: 'r1', name: 'Period 1' },
      { id: 'r2', name: 'Period 2' },
    ],
  }),
}));

const makeEditor = (overrides: Record<string, unknown> = {}) => {
  const selectRoster = vi.fn();
  const pickRandom = vi.fn();
  const setMode = vi.fn();
  const undo = vi.fn();
  const redo = vi.fn();
  const editor = {
    widget: { id: 'w1' },
    config: {},
    mode: 'view',
    setMode,
    widgetRoster: { rosterId: 'r1', selectRoster },
    otherSeatedClasses: [],
    pickRandom,
    canUndo: false,
    canRedo: false,
    undo,
    redo,
    ...overrides,
  } as unknown as SeatingEditor;
  return { editor, selectRoster, pickRandom, setMode, undo, redo };
};

const renderAt = (width: number, overrides?: Record<string, unknown>) => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  const made = makeEditor(overrides);
  const onPrint = vi.fn();
  render(<EditorTopBar editor={made.editor} onPrint={onPrint} />);
  return { ...made, onPrint };
};

const openMenu = (name = 'More actions') =>
  fireEvent.click(screen.getByRole('button', { name }));

describe('EditorTopBar', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps every control on the bar when there is room', () => {
    renderAt(900);
    expect(screen.getByRole('combobox', { name: 'Class' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick random' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('moves the class, pick and print controls into a menu when narrow', () => {
    const { pickRandom, onPrint } = renderAt(360);
    expect(screen.getByRole('tab', { name: 'Room' })).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    openMenu();
    expect(screen.getByRole('menuitem', { name: /Class/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pick random' }));
    expect(pickRandom).toHaveBeenCalled();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Print' }));
    expect(onPrint).toHaveBeenCalledWith(false);
  });

  it('moves the modes into the menu too at the smallest width', () => {
    const { setMode } = renderAt(150);
    expect(screen.queryByRole('tablist')).toBeNull();
    openMenu('Seating chart mode');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Seats' }));
    expect(setMode).toHaveBeenCalledWith('seats');
  });

  it('keeps the menu open for Undo and blocks a disabled Redo', () => {
    const { undo, redo } = renderAt(360, { mode: 'room', canUndo: true });
    openMenu();
    const redoItem = screen.getByRole('menuitem', { name: 'Redo' });
    expect(redoItem.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(redoItem);
    expect(redo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledTimes(2);
  });

  it('prints every class from the menu', () => {
    const { onPrint } = renderAt(360, {
      otherSeatedClasses: [{ id: 'r2', name: 'Period 2' }],
    });
    openMenu();
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Print every class' })
    );
    expect(onPrint).toHaveBeenCalledWith(true);
  });

  it('picks a class from the submenu', () => {
    const { selectRoster } = renderAt(360);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Class/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Period 2' }));
    expect(selectRoster).toHaveBeenCalledWith('r2', {});
  });
});
