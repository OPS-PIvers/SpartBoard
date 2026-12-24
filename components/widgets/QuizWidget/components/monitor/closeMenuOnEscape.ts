import type React from 'react';

export const closeMenuOnEscape =
  (open: boolean, close: () => void) =>
  (e: React.KeyboardEvent<HTMLElement>): void => {
    if (!open || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
    e.currentTarget
      .querySelector<HTMLElement>('button[aria-expanded]')
      ?.focus();
  };
