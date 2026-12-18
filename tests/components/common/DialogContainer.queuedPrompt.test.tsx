import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { DialogProvider } from '@/context/DialogContext';
import { DialogContainer } from '@/components/common/DialogContainer';
import { useDialog } from '@/context/useDialog';

vi.unmock('@/context/useDialog');

afterEach(cleanup);

const QueueTwoPrompts: React.FC = () => {
  const { showPrompt } = useDialog();
  return (
    <button
      onClick={() => {
        void showPrompt('First question', { defaultValue: 'foo' });
        void showPrompt('Second question', { defaultValue: 'bar' });
      }}
    >
      Trigger
    </button>
  );
};

describe('DialogContext queued prompts — input state must not leak between dialogs', () => {
  it('shows the second prompt dialog with its own defaultValue, not the first dialog leftover input', () => {
    render(
      <DialogProvider>
        <QueueTwoPrompts />
        <DialogContainer />
      </DialogProvider>
    );

    fireEvent.click(screen.getByText('Trigger'));

    const firstInput = screen.getByPlaceholderText<HTMLInputElement>('');
    expect(screen.getByText('First question')).toBeTruthy();
    expect(firstInput.value).toBe('foo');

    fireEvent.change(firstInput, { target: { value: 'edited by user' } });
    expect(firstInput.value).toBe('edited by user');

    fireEvent.click(screen.getByText('Submit'));

    expect(screen.getByText('Second question')).toBeTruthy();
    const secondInput = screen.getByPlaceholderText<HTMLInputElement>('');
    expect(secondInput.value).toBe('bar');
  });
});
