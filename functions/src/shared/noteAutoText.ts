export const AUTO_TEXT_SIZE = 'auto';
export const DEFAULT_NOTE_FONT_SIZE = 18;
export const MIN_AUTO_TEXT_PX = 14;

const WHOLE_WORDS_FROM_PX = 24;
const MAX_AUTO_TEXT_PX = 160;
const MAX_SHARE_OF_SHORT_SIDE = 0.2;

type Settings = object | undefined;

const read = (settings: Settings, key: string): unknown =>
  settings ? (settings as Record<string, unknown>)[key] : undefined;

const picksSize = (settings: Settings): boolean => {
  const size = read(settings, 'fontSize');
  return (
    read(settings, 'textSizePreset') !== undefined ||
    (typeof size === 'number' && size !== DEFAULT_NOTE_FONT_SIZE)
  );
};

export const newNoteUsesAutoText = (
  defaults: readonly Settings[],
  overrides: Settings
): boolean =>
  read(overrides, 'fontSize') === undefined &&
  read(overrides, 'textSizePreset') === undefined &&
  !defaults.some(picksSize);

export const maxAutoTextSize = (boxW: number, boxH: number): number =>
  Math.max(
    MIN_AUTO_TEXT_PX,
    Math.min(
      MAX_AUTO_TEXT_PX,
      Math.floor(Math.min(boxW, boxH) * MAX_SHARE_OF_SHORT_SIDE)
    )
  );

const largestPassing = (
  min: number,
  max: number,
  passes: (size: number) => boolean
): number => {
  let low = min;
  let high = max;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (passes(mid)) low = mid;
    else high = mid - 1;
  }
  return low;
};

export interface AutoTextProbe {
  fitsHeight: boolean;
  keepsWordsWhole: boolean;
}

export const fitAutoTextSize = (
  boxW: number,
  boxH: number,
  probe: (size: number, breakWords: boolean) => AutoTextProbe
): number => {
  const max = maxAutoTextSize(boxW, boxH);
  const whole = largestPassing(MIN_AUTO_TEXT_PX, max, (size) => {
    const result = probe(size, false);
    return result.fitsHeight && result.keepsWordsWhole;
  });
  if (whole >= Math.min(WHOLE_WORDS_FROM_PX, max)) return whole;
  return largestPassing(
    MIN_AUTO_TEXT_PX,
    Math.min(WHOLE_WORDS_FROM_PX, max),
    (size) => probe(size, true).fitsHeight
  );
};
