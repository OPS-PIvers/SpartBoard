import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WordLimitLine } from './WordLimitLine';

describe('WordLimitLine', () => {
  it('keeps its line while there is no message', () => {
    render(<WordLimitLine message={null} />);
    expect(screen.getByRole('status')).toHaveClass('min-h-5');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows the message', () => {
    render(<WordLimitLine message="Too long" />);
    expect(screen.getByRole('status')).toHaveTextContent('Too long');
  });
});
