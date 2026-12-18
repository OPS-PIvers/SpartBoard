import { createContext, useContext } from 'react';

export interface PageAnnotationHost {
  undo: () => void;
  clearAll: () => void;
}

export interface WidgetPageAnnotationValue {
  isAnnotating: boolean;
  color: string;
  width: number;
  setHost: (host: PageAnnotationHost | null) => void;
}

export const WidgetPageAnnotationContext =
  createContext<WidgetPageAnnotationValue | null>(null);

export const useWidgetPageAnnotation = () =>
  useContext(WidgetPageAnnotationContext);
