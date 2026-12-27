import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

afterEach(cleanup);

let dialog: Record<string, unknown> | null = null;
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ currentDialog: dialog }),
}));

import { DialogContainer } from '@/components/common/DialogContainer';

const page = () => (
  <>
    <button type="button">Opener</button>
    <DialogContainer />
    <button type="button">Behind</button>
  </>
);
const confirm = (id: string, message: string) => ({
  id,
  kind: 'confirm',
  message,
  options: { variant: 'info' },
  resolve: vi.fn(),
});
const button = (name: string) => screen.getByRole('button', { name });

describe('DialogContainer focus', () => {
  it('keeps its own first focus, holds Tab, and returns focus after a queue of dialogs', () => {
    dialog = null;
    const { rerender } = render(page());
    button('Opener').focus();
    dialog = confirm('a', 'One?');
    rerender(page());
    expect(button('Confirm')).toHaveFocus();
    fireEvent.keyDown(button('Confirm'), { key: 'Tab' });
    expect(button('Cancel')).toHaveFocus();
    fireEvent.keyDown(button('Cancel'), { key: 'Tab', shiftKey: true });
    expect(button('Confirm')).toHaveFocus();
    dialog = confirm('b', 'Two?');
    rerender(page());
    expect(button('Confirm')).toHaveFocus();
    fireEvent.keyDown(button('Confirm'), { key: 'Tab' });
    expect(button('Cancel')).toHaveFocus();
    dialog = null;
    rerender(page());
    expect(button('Opener')).toHaveFocus();
  });
});
