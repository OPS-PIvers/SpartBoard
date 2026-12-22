import type React from 'react';
import type { DraggableSyntheticListeners } from '@dnd-kit/core';

export const openOnEnter =
  (
    open: () => void,
    listeners: DraggableSyntheticListeners,
    isDragging: boolean
  ) =>
  (event: React.KeyboardEvent<HTMLElement>) => {
    const opens =
      event.key === 'Enter' &&
      event.target === event.currentTarget &&
      !isDragging;
    if (!opens) {
      listeners?.onKeyDown?.(event);
      return;
    }
    event.preventDefault();
    if (!event.repeat) open();
  };
