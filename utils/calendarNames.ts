type Names = Readonly<Record<string, string>>;

let names: Names = {};
const listeners = new Set<() => void>();

export function rememberCalendarName(id: string, name: string): void {
  if (names[id] === name) return;
  names = { ...names, [id]: name };
  listeners.forEach((listener) => listener());
}

export function getCalendarNames(): Names {
  return names;
}

export function subscribeCalendarNames(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
