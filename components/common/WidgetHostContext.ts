import { createContext, useContext, type RefObject } from 'react';

export const WidgetHostContext =
  createContext<RefObject<HTMLElement | null> | null>(null);

export const useWidgetHostRef = (): RefObject<HTMLElement | null> | null =>
  useContext(WidgetHostContext);
