const FRESHNESS_MS = 50;

let closedAt = 0;
let closedWidgetId: string | null = null;
let gestureAt = 0;
let gestureWidgetId: string | null = null;

const now = (): number => Date.now();

export const markSettingsJustClosed = (widgetId: string): void => {
  closedAt = now();
  closedWidgetId = widgetId;
};

export const wasSettingsJustClosed = (
  widgetId: string,
  at: number = now()
): boolean =>
  closedWidgetId === widgetId &&
  closedAt !== 0 &&
  at - closedAt <= FRESHNESS_MS &&
  at >= closedAt;

export const consumeSettingsJustClosed = (widgetId: string): boolean => {
  const fresh = wasSettingsJustClosed(widgetId);
  if (fresh) {
    closedAt = 0;
    closedWidgetId = null;
  }
  return fresh;
};

export const markSettingsClosedByGesture = (widgetId: string): void => {
  gestureAt = now();
  gestureWidgetId = widgetId;
};

export const wasSettingsClosedByGesture = (
  widgetId: string,
  at: number = now()
): boolean =>
  gestureWidgetId === widgetId &&
  gestureAt !== 0 &&
  at - gestureAt <= FRESHNESS_MS &&
  at >= gestureAt;

export const resetSettingsCloseSignal = (): void => {
  closedAt = 0;
  closedWidgetId = null;
  gestureAt = 0;
  gestureWidgetId = null;
};
