export const hasSavedDock = (
  profile: { dockItems?: unknown; dockInitialized?: unknown } | null | undefined
): boolean =>
  profile?.dockInitialized !== false &&
  (profile?.dockInitialized === true ||
    (Array.isArray(profile?.dockItems) && profile.dockItems.length > 0));
