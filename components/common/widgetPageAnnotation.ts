import { createContext, useContext } from 'react';

/** A widget that draws the window's Annotate strokes onto its own content (the PDF Viewer's pages). */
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
