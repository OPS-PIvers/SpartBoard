import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GettingStartedPage } from './GettingStartedPage';

const { spaNavigate, dialogState, auth, gettingStarted } = vi.hoisted(() => ({
  auth: { isAdmin: false, framed: false },
  gettingStarted: { current: {} },
  spaNavigate: vi.fn(),
  dialogState: { current: null as null | { id: string } },
}));

vi.mock('@/utils/plcPath', () => ({ spaNavigate }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    isAdmin: auth.isAdmin,
    canAccessFeature: (id: string) => id === 'page-frame' && auth.framed,
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showConfirm: vi.fn(),
    currentDialog: dialogState.current,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/components/sparty/useShowSparty', () => ({
  useShowSparty: () => false,
}));
vi.mock('@/components/tours/useCanRunLiveTour', () => ({
  useCanRunLiveTour: () => true,
}));
vi.mock('@/hooks/useGettingStarted', () => ({
  useGettingStarted: () => gettingStarted.current,
}));
vi.mock('@/hooks/useHelpResources', () => ({
  incrementHelpOpenCount: vi.fn(),
}));
vi.mock('@/components/help/HelpCopyLinkButton', () => ({
  HelpCopyLinkButton: () => null,
}));
vi.mock('@/hooks/useCopyShortLink', () => ({
  useCopyShortLink: () => ({ state: 'idle', copy: vi.fn() }),
}));

const EMPTY = {
  loading: false,
  essentials: [],
  nextSteps: [],
  essentialsDone: 0,
  nextEssential: null,
};
const tour = (id: string, title: string, done: boolean) => ({
  itemId: id,
  setId: `set-${id}`,
  done,
  item: { id, title },
});

describe.each([false, true])('GettingStartedPage, page frame %s', (framed) => {
  beforeEach(() => {
    auth.framed = framed;
    spaNavigate.mockClear();
    dialogState.current = null;
    gettingStarted.current = EMPTY;
    auth.isAdmin = false;
  });

  it('closes on Escape', () => {
    render(<GettingStartedPage />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(spaNavigate).toHaveBeenCalledWith('/');
  });

  it('leaves Escape to an open confirm dialog', () => {
    dialogState.current = { id: 'dialog-1' };
    render(<GettingStartedPage />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(spaNavigate).not.toHaveBeenCalled();
  });
});

describe('GettingStartedPage in the page frame', () => {
  beforeEach(() => {
    auth.framed = true;
    auth.isAdmin = false;
    dialogState.current = null;
    spaNavigate.mockClear();
    gettingStarted.current = EMPTY;
  });

  it('shows progress, both lists and Resume', () => {
    const essentials = [
      tour('a', 'Add classes', true),
      tour('b', 'Quiz', false),
    ];
    gettingStarted.current = {
      ...EMPTY,
      essentials,
      nextSteps: [tour('c', 'Results', false)],
      essentialsDone: 1,
      nextEssential: essentials[1],
    };
    render(<GettingStartedPage />);
    expect(
      screen.getByRole('dialog', { name: 'Getting Started' })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    ).toEqual(['Essentials', 'Next steps']);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(spaNavigate).toHaveBeenCalledWith('/');
  });

  it('leads with Next steps when there are no essentials', () => {
    gettingStarted.current = {
      ...EMPTY,
      nextSteps: [tour('c', 'Results', false)],
    };
    render(<GettingStartedPage />);
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    ).toEqual(['Next steps']);
  });

  it('keeps the page open when Escape closes the admin menu', () => {
    auth.isAdmin = true;
    const { container } = render(<GettingStartedPage />);
    const more = container.querySelector('[data-tour="getting-started.more"]');
    fireEvent.click(more as Element);
    const item = screen.getByRole('menuitem', {
      name: 'Restart Getting Started',
    });
    fireEvent.keyDown(item, { key: 'Escape' });
    expect(spaNavigate).not.toHaveBeenCalled();
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  });

  it('hides the menu from teachers', () => {
    const { container } = render(<GettingStartedPage />);
    expect(
      container.querySelector('[data-tour="getting-started.more"]')
    ).toBeNull();
  });
});
