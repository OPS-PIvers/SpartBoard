import { createElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { closeMenuOnEscape } from './closeMenuOnEscape';

describe('closeMenuOnEscape', () => {
  it('closes an open menu and focuses its trigger', () => {
    const close = vi.fn();
    render(
      createElement(
        'div',
        { onKeyDown: closeMenuOnEscape(true, close) },
        createElement(
          'button',
          { type: 'button', 'aria-expanded': true },
          'Menu'
        ),
        createElement('button', { type: 'button' }, 'Item')
      )
    );
    fireEvent.keyDown(screen.getByText('Item'), { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByText('Menu'));
  });
});
