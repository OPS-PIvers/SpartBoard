import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { LiveViewFrame } from './LiveViewPanel';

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
