import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { NumberLineTool } from './NumberLineTool';

describe('NumberLineTool', () => {
  it('renders without crashing with default props', () => {
    render(<NumberLineTool />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('renders the aria-label with min and max values', () => {
    render(<NumberLineTool min={-5} max={5} />);
    expect(screen.getByRole('img')).toHaveAttribute(
      'aria-label',
      'Number line from -5 to 5'
    );
  });

  it('renders in decimals mode without crashing', () => {
    render(<NumberLineTool min={0} max={5} mode="decimals" />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('renders in fractions mode without crashing', () => {
    render(<NumberLineTool min={0} max={4} mode="fractions" />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  describe('division-by-zero guard', () => {
    it('does not throw when min equals max', () => {
      expect(() => render(<NumberLineTool min={5} max={5} />)).not.toThrow();
    });

    it('renders an SVG element when min equals max', () => {
      render(<NumberLineTool min={5} max={5} />);
      expect(screen.getByRole('img')).toBeInTheDocument();
    });

    it('produces no NaN in SVG markup when min equals max', () => {
      const { container } = render(<NumberLineTool min={5} max={5} />);
      expect(container.innerHTML).not.toContain('NaN');
    });

    it('does not throw when min is greater than max', () => {
      expect(() => render(<NumberLineTool min={10} max={5} />)).not.toThrow();
    });

    it('produces no NaN in SVG markup when min > max', () => {
      const { container } = render(<NumberLineTool min={10} max={5} />);
      expect(container.innerHTML).not.toContain('NaN');
    });

    it('does not produce Infinity in SVG markup when min equals max', () => {
      const { container } = render(<NumberLineTool min={3} max={3} />);
      expect(container.innerHTML).not.toContain('Infinity');
    });
  });

  describe('fractions mode negative range labels', () => {
    it('shows "3/4" not "1 3/4" for the first sub-tick above -2 (at -1 3/4)', () => {
      const { container } = render(
        <NumberLineTool min={-2} max={2} mode="fractions" />
      );
      expect(container.innerHTML).not.toContain('1 3/4');
    });

    it('shows "2/4" not "1 2/4" for the second sub-tick below -1 (at -1 1/2)', () => {
      const { container } = render(
        <NumberLineTool min={-2} max={2} mode="fractions" />
      );
      expect(container.innerHTML).not.toContain('1 2/4');
    });

    it('does not show any mixed-number label (digit space digit/digit) below zero', () => {
      const { container } = render(
        <NumberLineTool min={-3} max={0} mode="fractions" />
      );
      expect(container.innerHTML).not.toMatch(/\d \d\/\d/);
    });
  });

  describe('MAX_RANGE cap', () => {
    it('clamps safeMax to min + 200 for extreme max values', () => {
      render(<NumberLineTool min={0} max={10000} />);
      expect(screen.getByRole('img')).toHaveAttribute(
        'aria-label',
        'Number line from 0 to 200'
      );
    });

    it('does not clamp when max is within the 200-unit window', () => {
      render(<NumberLineTool min={0} max={100} />);
      expect(screen.getByRole('img')).toHaveAttribute(
        'aria-label',
        'Number line from 0 to 100'
      );
    });

    it('clamps correctly for a negative-start range', () => {
      render(<NumberLineTool min={-50} max={5000} />);
      expect(screen.getByRole('img')).toHaveAttribute(
        'aria-label',
        'Number line from -50 to 150'
      );
    });
  });
});
