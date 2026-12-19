export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 5;
export const ZOOM_DEFAULT = 1;

export const SLIDER_MIN = 0;
export const SLIDER_MAX = 100;
export const SLIDER_MID = 50;

export const sliderToZoom = (sliderValue: number): number => {
  const v = Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, sliderValue));
  const z =
    v <= SLIDER_MID
      ? ZOOM_MIN + (v / SLIDER_MID) * (ZOOM_DEFAULT - ZOOM_MIN)
      : ZOOM_DEFAULT +
        ((v - SLIDER_MID) / SLIDER_MID) * (ZOOM_MAX - ZOOM_DEFAULT);
  return Math.round(z * 100) / 100;
};

export const zoomToSlider = (zoom: number): number => {
  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
  return z <= ZOOM_DEFAULT
    ? ((z - ZOOM_MIN) / (ZOOM_DEFAULT - ZOOM_MIN)) * SLIDER_MID
    : SLIDER_MID +
        ((z - ZOOM_DEFAULT) / (ZOOM_MAX - ZOOM_DEFAULT)) * SLIDER_MID;
};

export const clampZoom = (zoom: number): number => {
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
  return Math.round(clamped * 100) / 100;
};
