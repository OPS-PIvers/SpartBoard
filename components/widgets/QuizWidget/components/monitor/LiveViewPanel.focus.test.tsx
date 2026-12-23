import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LiveViewFrame } from './LiveViewPanel';
import { closeMenuOnEscape } from './closeMenuOnEscape';

const Opener = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <LiveViewFrame
          name="Ada"
          onClose={() => setOpen(false)}
          anchors={{ previous: {}, next: {}, close: {} }}
          gone={{ title: 'Gone', line: 'Line' }}
          body={null}
          aside={null}
        />
      )}
    </>
  );
};

describe('LiveViewFrame focus', () => {
  it('takes focus when opened and hands it back on close', () => {
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(opener);
  });
});

describe('closeMenuOnEscape', () => {
  it('closes an open menu and focuses its trigger', () => {
    const close = vi.fn();
    render(
      <div onKeyDown={closeMenuOnEscape(true, close)}>
        <button type="button" aria-expanded>
          Menu
        </button>
        <button type="button">Item</button>
      </div>
    );
    fireEvent.keyDown(screen.getByText('Item'), { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByText('Menu'));
  });
});
