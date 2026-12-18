import { createContext } from 'react';
import { CustomWidgetDoc, ToolMetadata } from '@/types';

export interface CustomWidgetsContextValue {
  customWidgets: CustomWidgetDoc[];
  customTools: ToolMetadata[];
  loading: boolean;
  saveCustomWidget: (
    doc: Omit<CustomWidgetDoc, 'id'> & { id?: string }
  ) => Promise<string>;
  setPublished: (id: string, published: boolean) => Promise<void>;
  deleteCustomWidget: (id: string) => Promise<void>;
}

export const CustomWidgetsContext =
  createContext<CustomWidgetsContextValue | null>(null);
