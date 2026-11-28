import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { ActiveClassChip } from './ActiveClassChip';
import { useDashboard } from '@/context/useDashboard';

vi.mock('@/context/useDashboard');

const rosters = [
  { id: 'r1', name: 'Period 1', studentCount: 2, students: [] },
  { id: 'r2', name: 'Period 2', studentCount: 3, students: [] },
];
const setActiveRoster = vi.fn();

describe('ActiveClassChip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as Mock).mockReturnValue({
      rosters,
      activeRosterId: null,
      setActiveRoster,
    });
  });

  it('renders nothing with no star when uncontrolled', () => {
    const { container } = render(<ActiveClassChip />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows Select class when controlled with no class', () => {
    const onSelectRoster = vi.fn();
    render(<ActiveClassChip rosterId={null} onSelectRoster={onSelectRoster} />);
    fireEvent.change(screen.getByLabelText('Select class'), {
      target: { value: 'r2' },
    });
    expect(onSelectRoster).toHaveBeenCalledWith('r2');
    expect(setActiveRoster).not.toHaveBeenCalled();
  });

  it("shows the widget's class, not the star, when controlled", () => {
    const onSelectRoster = vi.fn();
    (useDashboard as Mock).mockReturnValue({
      rosters,
      activeRosterId: 'r1',
      setActiveRoster,
    });
    render(<ActiveClassChip rosterId="r2" onSelectRoster={onSelectRoster} />);
    const select = screen.getByLabelText('Active class: Period 2');
    fireEvent.change(select, { target: { value: 'r1' } });
    expect(onSelectRoster).toHaveBeenCalledWith('r1');
    expect(setActiveRoster).not.toHaveBeenCalled();
  });
});
