import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { CoordinatePlaneTool } from './CoordinatePlaneTool';

describe('CoordinatePlaneTool', () => {
  const plot = (x: number) =>
    fireEvent.click(screen.getByRole('img', { name: 'Coordinate plane' }), {
      clientX: 32 + (x + 10) * 14.8,
      clientY: 180,
    });
  const labels = () =>
    screen
      .getAllByRole('button', { name: /^Point / })
      .map((p) => p.getAttribute('aria-label')?.split(' ')[1]);

  it('never gives two points the same letter after one is removed', () => {
    render(<CoordinatePlaneTool />);
    plot(1);
    plot(2);
    fireEvent.click(screen.getByRole('button', { name: /^Point A / }));
    plot(3);
    expect(labels()).toEqual(['B', 'A']);
    plot(4);
    expect(labels()).toEqual(['B', 'A', 'C']);
  });
});
