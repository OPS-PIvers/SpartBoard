const FRESHNESS_MS = 1000;

let openedId: string | null = null;
let openedAt = 0;

export const markSettingsOpenedLocally = (widgetId: string): void => {
  openedId = widgetId;
  openedAt = Date.now();
};

export const consumeLocalSettingsOpen = (widgetId: string): boolean => {
  const fresh = openedId === widgetId && Date.now() - openedAt <= FRESHNESS_MS;
  if (fresh) openedId = null;
  return fresh;
};

export const resetSettingsOpenSignal = (): void => {
  openedId = null;
  openedAt = 0;
};
