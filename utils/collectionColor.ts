const parseHex = (hex: string): { r: number; g: number; b: number } | null => {
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1];
  if (h.length === 3) {
    return {
      r: parseInt(h[0] + h[0], 16),
      g: parseInt(h[1] + h[1], 16),
      b: parseInt(h[2] + h[2], 16),
    };
  }
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
};

export const hexToRgba = (hex: string, alpha: number): string | undefined => {
  const rgb = parseHex(hex);
  if (!rgb) return undefined;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
};

const relativeLuminance = (rgb: {
  r: number;
  g: number;
  b: number;
}): number => {
  const lin = (c: number): number => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
};

const DARK_TEXT_THRESHOLD = 0.179;

export const pickReadableForeground = (hex: string): string => {
  const rgb = parseHex(hex);
  if (!rgb) return '#0f172a';
  return relativeLuminance(rgb) > DARK_TEXT_THRESHOLD ? '#0f172a' : '#ffffff';
};

const SLATE_900 = { r: 15, g: 23, b: 42 };

export const collectionTextColor = (hex: string): string | undefined => {
  const rgb = parseHex(hex);
  if (!rgb) return undefined;
  if (relativeLuminance(rgb) <= DARK_TEXT_THRESHOLD) return hex;
  const mix = {
    r: Math.round((rgb.r + SLATE_900.r) / 2),
    g: Math.round((rgb.g + SLATE_900.g) / 2),
    b: Math.round((rgb.b + SLATE_900.b) / 2),
  };
  return `rgb(${mix.r}, ${mix.g}, ${mix.b})`;
};
