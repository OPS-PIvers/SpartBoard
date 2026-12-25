import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { PatternBlocksTool } from './PatternBlocksTool';

describe('PatternBlocksTool placement', () => {
  it('keeps every added block on the canvas in its own spot', () => {
    render(<PatternBlocksTool />);
    for (let i = 0; i < 27; i++) {
      fireEvent.click(screen.getByTitle('Hexagon'));
    }
    const spots = screen
      .getAllByRole('button', { name: 'hexagon block' })
      .map((block) => block.getAttribute('transform') ?? '');
    expect(new Set(spots).size).toBe(27);
    for (const spot of spots) {
      const [x, y] = (/translate\(([^)]+)\)/.exec(spot)?.[1] ?? '')
        .split(',')
        .map(Number);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(420);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(260);
    }
  });
});
