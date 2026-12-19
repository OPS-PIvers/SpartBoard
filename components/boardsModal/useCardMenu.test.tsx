import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useCardMenu } from './useCardMenu';

const Menu = () => {
  const { menuRef, style, onKeyDown } = useCardMenu({ x: 0, y: 0 }, vi.fn());
  return (
    <div ref={menuRef} style={style} onKeyDown={onKeyDown}>
      <button role="menuitem">A</button>
      <button role="menuitem">B</button>
      <button role="menuitem">C</button>
      <button data-testid="outside">x</button>
    </div>
  );
};

describe('useCardMenu keyboard navigation', () => {
  it('ArrowUp with focus outside the items lands on the last item', () => {
    render(<Menu />);
    const outside = screen.getByTestId('outside');
    outside.focus();
    fireEvent.keyDown(outside, { key: 'ArrowUp' });
    expect(document.activeElement?.textContent).toBe('C');
  });

  it('ArrowDown with focus outside the items lands on the first item', () => {
    render(<Menu />);
    const outside = screen.getByTestId('outside');
    outside.focus();
    fireEvent.keyDown(outside, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('A');
  });
});
