import { createContext, useContext, type CSSProperties } from 'react';
import type { WidgetType } from '@/types';
import { LIBRARY_HEADER_ACCENTS } from './library/libraryAccents';

export const WidgetAccentContext = createContext<string | undefined>(undefined);

export const useWidgetAccent = (): string | undefined =>
  useContext(WidgetAccentContext);

export const widgetAccentVars = (accent: string): CSSProperties =>
  ({
    '--brand-blue-primary': accent,
    '--brand-blue-dark': `color-mix(in oklab, ${accent} 78%, black)`,
    '--brand-blue-light': `color-mix(in oklab, ${accent} 90%, black)`,
    '--brand-blue-lighter': `color-mix(in oklab, ${accent} 9%, white)`,
  }) as CSSProperties;

export const widgetDialogAccent = (type: WidgetType): string | undefined =>
  LIBRARY_HEADER_ACCENTS[type];
