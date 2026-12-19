import type React from 'react';

export const isImeComposing = (e: React.KeyboardEvent): boolean =>
  e.nativeEvent.isComposing || e.keyCode === 229;
