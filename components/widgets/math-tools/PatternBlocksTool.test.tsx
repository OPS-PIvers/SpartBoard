import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { PatternBlocksTool } from './PatternBlocksTool';

const SHAPES = [
  'Hexagon',
  'Trapezoid',
  'Triangle',
  'Wide Rhombus',
  'Narrow Rhombus',
  'Square',
];

const placed = () =>
  screen.getAllByRole('button', { name: / block$/ }).map((block) => {
    const [x, y] = (
      /translate\(([^)]+)\)/.exec(block.getAttribute('transform') ?? '')?.[1] ??
      ''
    )
      .split(',')
      .map(Number);
    const reach = Math.max(
      ...(block.getAttribute('points') ?? '')
        .split(' ')
        .map((point) => Math.hypot(...point.split(',').map(Number)))
    );
    return { x, y, reach };
  });

describe('PatternBlocksTool placement', () => {
  it.each(SHAPES)(
    'keeps every %s fully on the canvas at any rotation',
    (name) => {
      render(<PatternBlocksTool />);
      for (let i = 0; i < 90; i++) {
        fireEvent.click(screen.getByTitle(name));
      }
      for (const { x, y, reach } of placed()) {
        expect(x - reach).toBeGreaterThanOrEqual(0);
        expect(x + reach).toBeLessThanOrEqual(420);
        expect(y - reach).toBeGreaterThanOrEqual(0);
        expect(y + reach).toBeLessThanOrEqual(260);
      }
    }
  );

  it('gives each new block its own spot past the first layers', () => {
    render(<PatternBlocksTool />);
    for (let i = 0; i < 90; i++) {
      fireEvent.click(screen.getByTitle('Hexagon'));
    }
    const spots = placed().map(({ x, y }) => `${x},${y}`);
    expect(new Set(spots).size).toBe(90);
  });
});
