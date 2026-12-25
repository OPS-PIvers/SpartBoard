import { fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { NumberLineTool } from './NumberLineTool';

describe('NumberLineTool', () => {
  it('renders the aria-label with min and max values', () => {
    render(<NumberLineTool min={-5} max={5} />);
    expect(screen.getByRole('img')).toHaveAttribute(
      'aria-label',
      'Number line from -5 to 5'
    );
  });

  describe('division-by-zero guard', () => {
    it('renders an SVG element when min equals max', () => {
      render(<NumberLineTool min={5} max={5} />);
      expect(screen.getByRole('img')).toBeInTheDocument();
    });

    it('produces no NaN in SVG markup when min equals max', () => {
      const { container } = render(<NumberLineTool min={5} max={5} />);
      expect(container.innerHTML).not.toContain('NaN');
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

describe('NumberLineTool range boxes', () => {
  const clamp = (n: number) => Math.max(-1000, Math.min(1000, n));
  const Harness: React.FC = () => {
    const [range, setRange] = useState({ min: -10, max: 10 });
    return (
      <NumberLineTool
        min={range.min}
        max={range.max}
        onRangeChange={(min, max) =>
          setRange({ min: clamp(min), max: clamp(max) })
        }
      />
    );
  };
  const line = () => screen.getByRole('img').getAttribute('aria-label');

  it.each(['Min:', 'Max:'])(
    'leaves %s empty while it is cleared and keeps the old range',
    (label) => {
      render(<Harness />);
      const box = screen.getByLabelText<HTMLInputElement>(label);
      fireEvent.change(box, { target: { value: '' } });
      expect(box.value).toBe('');
      expect(line()).toBe('Number line from -10 to 10');
    }
  );

  it('accepts a negative number typed after clearing the box', () => {
    render(<Harness />);
    const box = screen.getByLabelText<HTMLInputElement>('Min:');
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.change(box, { target: { value: '-5' } });
    expect(box.value).toBe('-5');
    expect(line()).toBe('Number line from -5 to 10');
  });

  it('shows the range in use again when an empty box loses focus', () => {
    render(<Harness />);
    const box = screen.getByLabelText<HTMLInputElement>('Min:');
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
    expect(box.value).toBe('-10');
  });

  it('shows the range in use again when Enter is pressed on an empty box', () => {
    render(<Harness />);
    const box = screen.getByLabelText<HTMLInputElement>('Max:');
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('10');
  });

  it.each([
    ['Max:', '5000', '1000'],
    ['Min:', '-5000', '-1000'],
  ])('shows the clamped value in %s', (label, typed, shown) => {
    render(<Harness />);
    const box = screen.getByLabelText<HTMLInputElement>(label);
    fireEvent.change(box, { target: { value: typed } });
    expect(box.value).toBe(shown);
  });
});
