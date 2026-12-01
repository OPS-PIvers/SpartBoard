import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ResultsDrillRow } from '@/components/widgets/QuizWidget/components/results/ResultsHome';

describe('ResultsDrillRow', () => {
  it('is a plain row with no button or chevron without onClick', () => {
    const { container } = render(
      <ResultsDrillRow label="casa" secondary="house" detail="5/5" />
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(screen.getByText('house')).toBeInTheDocument();
    expect(screen.getByText('5/5')).toBeInTheDocument();
  });

  it('opens its drill-down as a button with a chevron', () => {
    const onClick = vi.fn();
    const { container } = render(
      <ResultsDrillRow label="Q1" detail="3 wrong" onClick={onClick} />
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('colors the detail rose for the danger tone', () => {
    render(<ResultsDrillRow label="r" detail="2/4" tone="danger" />);
    expect(screen.getByText('2/4').className).toContain('text-rose-600');
  });
});
