export const PANEL_PCT_DEFAULT = 50;
export const PANEL_PCT_MIN = 25;
export const PANEL_PCT_MAX = 75;
export const PANEL_PCT_STEP = 2;
const STORAGE_KEY = 'sb_quiz_stimulus_panel_pct';

export const clampPanelPct = (pct: number): number =>
  Number.isFinite(pct)
    ? Math.min(
        PANEL_PCT_MAX,
        Math.max(PANEL_PCT_MIN, Math.round(pct * 10) / 10)
      )
    : PANEL_PCT_DEFAULT;

export function readPanelPct(): number {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return raw === null ? PANEL_PCT_DEFAULT : clampPanelPct(Number(raw));
  } catch {
    return PANEL_PCT_DEFAULT;
  }
}

export function writePanelPct(pct: number): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, String(pct));
  } catch {
    // Storage can be blocked; the width then lasts until the page reloads.
  }
}

export function panelPctForKey(key: string, pct: number): number | null {
  if (key === 'ArrowLeft') return clampPanelPct(pct - PANEL_PCT_STEP);
  if (key === 'ArrowRight') return clampPanelPct(pct + PANEL_PCT_STEP);
  if (key === 'Home') return PANEL_PCT_MIN;
  if (key === 'End') return PANEL_PCT_MAX;
  if (key === 'Enter') return PANEL_PCT_DEFAULT;
  return null;
}

const FILL_MAX_UPSCALE = 2;
const FILL_MIN_WIDTH_SHARE = 0.45;

export function panelImageFit(
  natural: { w: number; h: number },
  box: { w: number; maxH: number; beside: boolean }
): number {
  const byWidth = Math.min(FILL_MAX_UPSCALE, box.w / natural.w);
  const whole = Math.min(byWidth, box.maxH / natural.h);
  return !box.beside || natural.w * whole >= box.w * FILL_MIN_WIDTH_SHARE
    ? whole
    : byWidth;
}
