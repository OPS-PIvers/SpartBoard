import { vi } from 'vitest';

export const idleCanvasStore = {
  useDashboardActions: () => ({ updateWidget: vi.fn(), addToast: vi.fn() }),
  useIsActiveBoardReadOnly: () => false,
  useIsWidgetSelected: () => false,
  useDashboardCanvasStateGetter: () => () => ({ activeDashboard: null }),
};
