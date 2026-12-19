const importing = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

const notify = () => {
  version += 1;
  listeners.forEach((cb) => cb());
};

export const beginLinkedCollectionImport = (linkId: string): void => {
  importing.add(linkId);
  notify();
};

export const endLinkedCollectionImport = (linkId: string): void => {
  if (importing.delete(linkId)) notify();
};

export const isLinkedCollectionImporting = (linkId: string): boolean =>
  importing.has(linkId);

export const subscribeLinkedCollectionImports = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export const linkedCollectionImportsVersion = (): number => version;
