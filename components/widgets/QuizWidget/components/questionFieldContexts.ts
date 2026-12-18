import React from 'react';

export const PromptFooterContext = React.createContext<{
  stimuliSlot: HTMLElement | null;
  modifiedSlot: HTMLElement | null;
} | null>(null);
