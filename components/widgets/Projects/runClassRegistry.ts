// The run classes each mounted Projects board shows, so a class switch elsewhere can offer to follow (S13).
const runClassIds = new Map<string, readonly string[]>();

export function setRunClassIds(widgetId: string, ids: readonly string[]) {
  runClassIds.set(widgetId, ids);
}

export function clearRunClassIds(widgetId: string) {
  runClassIds.delete(widgetId);
}

export function getRunClassIds(widgetId: string): readonly string[] {
  return runClassIds.get(widgetId) ?? [];
}
