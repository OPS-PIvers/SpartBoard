import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PlcDashboardRail } from '@/components/plc/PlcDashboardRail';

describe('PlcDashboardRail', () => {
  it('renders a row per visible section and marks the active one', () => {
    const onSelect = vi.fn();
    render(
      <PlcDashboardRail
        activeSection="home"
        onSelect={onSelect}
        visibleSections={[
          { id: 'home', label: 'Home', icon: () => null },
          { id: 'assessments', label: 'Assessments', icon: () => null },
        ]}
      />
    );
    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Assessments' }));
    expect(onSelect).toHaveBeenCalledWith('assessments');
  });

  it('hides on a phone unless asked to show', () => {
    const { rerender } = render(
      <PlcDashboardRail
        activeSection="home"
        onSelect={vi.fn()}
        visibleSections={[{ id: 'home', label: 'Home', icon: () => null }]}
      />
    );
    expect(screen.getByRole('navigation')).toHaveClass('max-md:hidden');
    rerender(
      <PlcDashboardRail
        activeSection="home"
        onSelect={vi.fn()}
        visibleSections={[{ id: 'home', label: 'Home', icon: () => null }]}
        showOnPhone
      />
    );
    expect(screen.getByRole('navigation')).not.toHaveClass('max-md:hidden');
  });
});
