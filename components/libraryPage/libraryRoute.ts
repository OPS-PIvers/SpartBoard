export const LIBRARY_FROM_SIDEBAR = { libraryFrom: 'sidebar' } as const;

export const openedFromSidebar = (state: unknown): boolean =>
  typeof state === 'object' &&
  state !== null &&
  (state as { libraryFrom?: unknown }).libraryFrom === 'sidebar';
