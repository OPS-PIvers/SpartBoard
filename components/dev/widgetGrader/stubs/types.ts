import type React from 'react';

export interface WidgetStub {
  install?: () => void;
  Wrapper?: React.FC<{ children: React.ReactNode }>;
}
