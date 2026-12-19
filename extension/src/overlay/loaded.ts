export const OVERLAY_LOADED = Symbol.for('spartboard.overlay.loaded');

export const overlayLoaded = () =>
  !!(globalThis as typeof globalThis & { [OVERLAY_LOADED]?: true })[
    OVERLAY_LOADED
  ];
