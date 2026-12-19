import React, { useContext } from 'react';
import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { DialogProvider } from '@/context/DialogContext';
import {
  DialogContext,
  type DialogContextValue,
} from '@/context/DialogContextValue';

describe('DialogProvider resolve', () => {
  it('a second resolve call does not dismiss the next queued dialog', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <DialogProvider>{children}</DialogProvider>
    );
    const { result } = renderHook(
      () => useContext(DialogContext) as DialogContextValue,
      { wrapper }
    );
    act(() => {
      void result.current.showConfirm('first');
      void result.current.showConfirm('second');
    });
    const first = result.current.currentDialog;
    expect(first?.message).toBe('first');
    act(() => {
      if (first?.kind === 'confirm') first.resolve(true);
    });
    expect(result.current.currentDialog?.message).toBe('second');
    act(() => {
      if (first?.kind === 'confirm') first.resolve(true);
    });
    expect(result.current.currentDialog?.message).toBe('second');
  });
});
