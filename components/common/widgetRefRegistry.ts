export const widgetRefRegistry = new Map<string, HTMLDivElement>();

export type WidgetOverride =
  | { x: number; y: number; w?: undefined; h?: undefined }
  | { x: number; y: number; w: number; h: number };

const overrides = new Map<string, WidgetOverride>();
const listeners = new Map<string, Set<() => void>>();

export function setWidgetOverride(
  id: string,
  value: WidgetOverride | null
): void {
  if (value == null) {
    if (!overrides.has(id)) return;
    overrides.delete(id);
  } else {
    overrides.set(id, value);
  }
  const set = listeners.get(id);
  if (set) {
    for (const fn of set) fn();
  }
}

export function getWidgetOverride(id: string): WidgetOverride | undefined {
  return overrides.get(id);
}

export function subscribeWidgetOverride(
  id: string,
  fn: () => void
): () => void {
  let set = listeners.get(id);
  if (!set) {
    set = new Set();
    listeners.set(id, set);
  }
  set.add(fn);
  return () => {
    const current = listeners.get(id);
    if (!current) return;
    current.delete(fn);
    if (current.size === 0) listeners.delete(id);
  };
}
