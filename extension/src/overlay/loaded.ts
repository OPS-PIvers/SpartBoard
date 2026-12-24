export const OVERLAY_HOST_SELECTOR = 'div[data-spartboard-tour-overlay]';

export const OVERLAY_LOADED = Symbol.for('spartboard.overlay.loaded');

export const overlayLoaded = () =>
  !!(globalThis as typeof globalThis & { [OVERLAY_LOADED]?: true })[
    OVERLAY_LOADED
  ];
