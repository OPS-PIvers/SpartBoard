import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RandomClassContextButton } from './RandomClassContextButton';
import { useDashboard } from '@/context/useDashboard';
import { getLocalIsoDate } from '@/utils/localDate';
import type { ClassRoster } from '@/types';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: vi.fn(),
}));

const today = getLocalIsoDate();

const makeRoster = (
  id: string,
  name: string,
  studentCount = 20,
  absentIds: string[] = []
): ClassRoster => ({
  id,
  name,
  driveFileId: null,
  studentCount,
  createdAt: 0,
  students: Array.from({ length: studentCount }, (_, i) => ({
    id: `${id}-s${i}`,
    firstName: `First${i}`,
    lastName: `Last${i}`,
    pin: String(i + 1).padStart(2, '0'),
  })),
  absent:
    absentIds.length > 0 ? { date: today, studentIds: absentIds } : undefined,
});

const noop = () => undefined;

const mockUseDashboard = (rosters: ClassRoster[]) => {
  (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    rosters,
  });
};

describe('RandomClassContextButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when there is no active roster', () => {
    mockUseDashboard([]);
    const { container } = render(
      <RandomClassContextButton
        roster={null}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders an interactive button when a roster is active', () => {
    const r = makeRoster('r1', 'Period 1');
    mockUseDashboard([r]);
    render(
      <RandomClassContextButton
        roster={r}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    const button = screen.getByRole('button', {
      name: /Active class: Period 1/i,
    });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows an absent count badge when students are marked absent today', () => {
    const r = makeRoster('r1', 'Period 1', 20, ['r1-s0', 'r1-s1', 'r1-s2']);
    mockUseDashboard([r]);
    render(
      <RandomClassContextButton
        roster={r}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    expect(
      screen.getByRole('button', { name: /3 students marked absent today/i })
    ).toBeInTheDocument();
  });

  it('uses singular grammar in the aria-label when exactly one student is absent', () => {
    const r = makeRoster('r1', 'Period 1', 20, ['r1-s0']);
    mockUseDashboard([r]);
    render(
      <RandomClassContextButton
        roster={r}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    expect(
      screen.getByRole('button', { name: /1 student marked absent today/i })
    ).toBeInTheDocument();
  });

  it('omits absent phrasing from the aria-label in custom-names mode', () => {
    const r = makeRoster('r1', 'Period 1', 20, ['r1-s0', 'r1-s1']);
    const r2 = makeRoster('r2', 'Period 2');
    mockUseDashboard([r, r2]);
    render(
      <RandomClassContextButton
        roster={r}
        rosterMode="custom"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    const trigger = screen.getByRole('button', {
      name: /Active class: Period 1/i,
    });
    expect(trigger.getAttribute('aria-label')).not.toMatch(/absent/i);
  });

  it('hides the absent-count badge when canMarkAbsent is false (stale state)', () => {
    const r: ClassRoster = {
      id: 'r1',
      name: 'Period 1',
      driveFileId: null,
      studentCount: 0,
      createdAt: 0,
      students: [],
      absent: { date: today, studentIds: ['ghost-1', 'ghost-2'] },
    };
    mockUseDashboard([r]);
    render(
      <RandomClassContextButton
        roster={r}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    expect(screen.queryByText('2')).not.toBeInTheDocument();
  });

  it('opens the popover and lists rosters as menuitemradio (multi-class)', () => {
    const r1 = makeRoster('r1', 'Period 1');
    const r2 = makeRoster('r2', 'Period 2');
    mockUseDashboard([r1, r2]);
    render(
      <RandomClassContextButton
        roster={r1}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Active class: Period 1/i })
    );
    const items = screen.getAllByRole('menuitemradio');
    expect(items).toHaveLength(2);
    const active = items.find((i) => i.getAttribute('aria-checked') === 'true');
    expect(active?.textContent).toMatch(/Period 1/);
  });

  it('focuses the active roster (aria-checked) on open, not the first item', () => {
    const r1 = makeRoster('r1', 'Period 1');
    const r2 = makeRoster('r2', 'Period 2');
    const r3 = makeRoster('r3', 'Period 3');
    mockUseDashboard([r1, r2, r3]);
    render(
      <RandomClassContextButton
        roster={r3}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Active class: Period 3/i })
    );
    const active = screen.getByRole('menuitemradio', {
      checked: true,
    });
    expect(document.activeElement).toBe(active);
  });

  it('shows a visible Classes label', () => {
    const r1 = makeRoster('r1', 'Period 1');
    mockUseDashboard([r1, makeRoster('r2', 'Period 2')]);
    render(
      <RandomClassContextButton
        roster={r1}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    expect(screen.getByText('Classes')).toBeInTheDocument();
  });

  it("checks the widget's own class", () => {
    const r1 = makeRoster('r1', 'Period 1');
    const r2 = makeRoster('r2', 'Period 2');
    mockUseDashboard([r1, r2]);
    render(
      <RandomClassContextButton
        roster={r1}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={vi.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Active class: Period 1/i })
    );
    expect(
      screen.getByRole('menuitemradio', { checked: true }).textContent
    ).toMatch(/Period 1/);
  });

  it('calls onSelectClass when a different class is picked', () => {
    const r1 = makeRoster('r1', 'Period 1');
    const r2 = makeRoster('r2', 'Period 2');
    mockUseDashboard([r1, r2]);
    const onSelectClass = vi.fn();
    render(
      <RandomClassContextButton
        roster={r1}
        rosterMode="class"
        onOpenAbsentModal={noop}
        onSelectClass={onSelectClass}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Active class: Period 1/i })
    );
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Period 2/i }));
    expect(onSelectClass).toHaveBeenCalledWith('r2', null);
  });

  it('opens the absent modal via the popover action', () => {
    const r = makeRoster('r1', 'Period 1');
    mockUseDashboard([r]);
    const onOpen = vi.fn();
    render(
      <RandomClassContextButton
        roster={r}
        rosterMode="class"
        onOpenAbsentModal={onOpen}
        onSelectClass={noop}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Active class: Period 1/i })
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Mark absent students/i })
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('hides the absent action in custom roster mode', () => {
    const r1 = makeRoster('r1', 'Period 1');
    const r2 = makeRoster('r2', 'Period 2');
    mockUseDashboard([r1, r2]);
    render(
      <RandomClassContextButton
        roster={r1}
        rosterMode="custom"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Active class: Period 1/i })
    );
    expect(
      screen.queryByRole('menuitem', { name: /Mark absent students/i })
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(2);
  });

  describe('Escape does not leak to window-level handlers', () => {
    it('closes the popover on Escape and stops propagation before it reaches window listeners', () => {
      const r1 = makeRoster('r1', 'Period 1');
      const r2 = makeRoster('r2', 'Period 2');
      mockUseDashboard([r1, r2]);
      render(
        <RandomClassContextButton
          roster={r1}
          rosterMode="class"
          onOpenAbsentModal={noop}
          onSelectClass={noop}
        />
      );
      fireEvent.click(
        screen.getByRole('button', { name: /Active class: Period 1/i })
      );
      expect(screen.getByRole('menu')).toBeInTheDocument();

      const windowKeydownSpy = vi.fn();
      window.addEventListener('keydown', windowKeydownSpy);

      try {
        fireEvent.keyDown(document, { key: 'Escape', bubbles: true });

        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(windowKeydownSpy).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener('keydown', windowKeydownSpy);
      }
    });
  });

  it('renders a static (non-interactive) chip when only one class exists and rosterMode is custom', () => {
    const r = makeRoster('r1', 'Period 1');
    mockUseDashboard([r]);
    const { container } = render(
      <RandomClassContextButton
        roster={r}
        rosterMode="custom"
        onOpenAbsentModal={noop}
        onSelectClass={noop}
      />
    );
    expect(
      screen.queryByRole('button', { name: /Active class: Period 1/i })
    ).not.toBeInTheDocument();
    expect(container.firstChild).not.toBeNull();
  });
});
