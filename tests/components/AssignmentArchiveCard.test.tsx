import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { AssignmentArchiveCard } from '@/components/common/library/AssignmentArchiveCard';
import { Z_INDEX } from '@/config/zIndex';
import type {
  AssignmentStatusBadge,
  LibraryMenuAction,
  LibraryPrimaryAction,
} from '@/components/common/library/types';

class ResizeObserverSpy {
  static instances: ResizeObserverSpy[] = [];
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  constructor(public callback: ResizeObserverCallback) {
    ResizeObserverSpy.instances.push(this);
  }
}

interface Assignment {
  id: string;
  quizTitle: string;
}

const ASSIGNMENT: Assignment = { id: 'a1', quizTitle: 'My Quiz' };

const LIVE_STATUS: AssignmentStatusBadge = {
  label: 'Live',
  tone: 'success',
  dot: true,
};

const ENDED_STATUS: AssignmentStatusBadge = {
  label: 'Ended',
  tone: 'neutral',
};

const basePrimary: LibraryPrimaryAction = {
  label: 'Monitor',
  onClick: vi.fn(),
};

describe('AssignmentArchiveCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ResizeObserverSpy.instances.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a live run as a green dot and plain text, not a badge', () => {
    render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="active"
        status={LIVE_STATUS}
        primaryAction={{ ...basePrimary, onClick: vi.fn() }}
        title={ASSIGNMENT.quizTitle}
      />
    );
    const text = screen.getByTestId('assignment-status-text');
    expect(text).toHaveTextContent('Live');
    expect(text.querySelector('.bg-emerald-500')).toBeInTheDocument();
    expect(
      screen.queryByTestId('assignment-status-badge')
    ).not.toBeInTheDocument();
  });

  it('shows a normal ended run as plain text in archive mode', () => {
    const { container } = render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="archive"
        status={ENDED_STATUS}
        primaryAction={{ ...basePrimary, label: 'Results', onClick: vi.fn() }}
        title={ASSIGNMENT.quizTitle}
      />
    );
    expect(screen.getByTestId('assignment-status-text')).toHaveTextContent(
      'Ended'
    );
    expect(
      screen.queryByTestId('assignment-status-badge')
    ).not.toBeInTheDocument();
    const card = container.firstChild as HTMLElement;
    expect(card.className).toContain('opacity-70');
  });

  it('keeps a badge for a paused run', () => {
    render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="active"
        status={{ label: 'Paused', tone: 'warn', dot: true }}
        title={ASSIGNMENT.quizTitle}
      />
    );
    const badge = screen.getByTestId('assignment-status-badge');
    expect(badge).toHaveTextContent('Paused');
    expect(badge.className).toContain('bg-amber-100');
    expect(
      screen.queryByTestId('assignment-status-text')
    ).not.toBeInTheDocument();
  });

  it('opens overflow menu on click and closes on outside click', () => {
    const secondary: LibraryMenuAction[] = [
      { id: 'edit', label: 'Edit', onClick: vi.fn() },
      { id: 'share', label: 'Share', onClick: vi.fn() },
    ];
    render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="active"
        status={LIVE_STATUS}
        primaryAction={{ ...basePrimary, onClick: vi.fn() }}
        secondaryActions={secondary}
        title={ASSIGNMENT.quizTitle}
      />
    );
    const trigger = screen.getByRole('button', { name: 'More actions' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Edit/ })).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('portals the overflow menu above widgets with an accumulated z-index', () => {
    const secondary: LibraryMenuAction[] = [
      { id: 'edit', label: 'Edit', onClick: vi.fn() },
    ];
    render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="active"
        status={LIVE_STATUS}
        primaryAction={{ ...basePrimary, onClick: vi.fn() }}
        secondaryActions={secondary}
        title={ASSIGNMENT.quizTitle}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu');
    const menuZ = Number(menu.style.zIndex);
    const accumulatedWidgetZ = 75;
    expect(menuZ).toBeGreaterThan(accumulatedWidgetZ);
    expect(menuZ).toBe(Z_INDEX.popover);
  });

  it('closes the overflow menu when the host widget resizes (e.g. Alt+M maximize/restore)', () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverSpy);
    const secondary: LibraryMenuAction[] = [
      { id: 'edit', label: 'Edit', onClick: vi.fn() },
    ];
    render(
      <div data-draggable-window="">
        <AssignmentArchiveCard<Assignment>
          assignment={ASSIGNMENT}
          mode="active"
          status={LIVE_STATUS}
          primaryAction={{ ...basePrimary, onClick: vi.fn() }}
          secondaryActions={secondary}
          title={ASSIGNMENT.quizTitle}
        />
      </div>
    );
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    expect(ResizeObserverSpy.instances).toHaveLength(1);
    const instance = ResizeObserverSpy.instances[0];
    act(() => {
      instance.callback([], instance);
    });
    expect(screen.getByRole('menu')).toBeInTheDocument();

    act(() => {
      instance.callback([], instance);
    });

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('styles destructive actions with destructive classes', () => {
    const secondary: LibraryMenuAction[] = [
      { id: 'edit', label: 'Edit', onClick: vi.fn() },
      {
        id: 'delete',
        label: 'Delete',
        onClick: vi.fn(),
        destructive: true,
      },
    ];
    render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="active"
        status={LIVE_STATUS}
        primaryAction={{ ...basePrimary, onClick: vi.fn() }}
        secondaryActions={secondary}
        title={ASSIGNMENT.quizTitle}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const deleteBtn = screen.getByRole('menuitem', { name: /Delete/ });
    expect(deleteBtn.className).toContain('text-brand-red-dark');
    const editBtn = screen.getByRole('menuitem', { name: /Edit/ });
    expect(editBtn.className).not.toContain('text-brand-red-dark');
  });

  it('renders disabled primary action with disabledReason as tooltip', () => {
    const onClick = vi.fn();
    render(
      <AssignmentArchiveCard<Assignment>
        assignment={ASSIGNMENT}
        mode="active"
        status={LIVE_STATUS}
        primaryAction={{
          label: 'Monitor',
          onClick,
          disabled: true,
          disabledReason: 'Session not started',
        }}
        title={ASSIGNMENT.quizTitle}
      />
    );
    const btn = screen.getByRole('button', { name: /Monitor/ });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('title', 'Session not started');
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });
});
