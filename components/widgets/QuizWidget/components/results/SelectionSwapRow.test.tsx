import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SelectionSwapRow } from './SelectionSwapRow';

describe('SelectionSwapRow', () => {
  it('shows the row alone when nothing is selected', () => {
    render(<SelectionSwapRow bar={null}>Sort students</SelectionSwapRow>);
    expect(screen.getByText('Sort students')).not.toHaveClass('invisible');
  });

  it('stacks the bar in the same grid cell as the hidden row', () => {
    render(
      <SelectionSwapRow bar={<span>1 selected</span>}>
        Sort students
      </SelectionSwapRow>
    );
    const row = screen.getByText('Sort students');
    const bar = screen.getByText('1 selected').parentElement;
    expect(row).toHaveClass('invisible', '[grid-area:1/1]');
    expect(bar).toHaveClass('[grid-area:1/1]');
    expect(bar).not.toHaveClass('absolute');
  });
});
