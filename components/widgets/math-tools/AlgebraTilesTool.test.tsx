import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { AlgebraTilesTool } from './AlgebraTilesTool';

const add = (title: string, times = 1) => {
  for (let i = 0; i < times; i++) {
    fireEvent.click(screen.getByTitle(`Add ${title}`));
  }
};

const clearTiles = () => {
  screen
    .queryAllByRole('button', { name: /^Remove .* tile$/ })
    .forEach((tile) => fireEvent.click(tile));
};

const expression = () =>
  screen.getByRole('img').getAttribute('aria-label')?.split('showing ')[1];

describe('AlgebraTilesTool expression', () => {
  it('subtracts a negative constant after a negative x term', () => {
    render(<AlgebraTilesTool />);
    clearTiles();
    add('x²');
    add('−x');
    add('−1', 2);
    expect(expression()).toBe('x² − x − 2');
  });

  it('uses the minus sign on a leading negative coefficient', () => {
    render(<AlgebraTilesTool />);
    clearTiles();
    add('−x²', 3);
    add('−1');
    expect(expression()).toBe('−3x² − 1');
  });
});
