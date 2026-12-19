export interface ClassColor {
  bar: string;
  soft: string;
  ink: string;
}

const PALETTE: readonly ClassColor[] = [
  { bar: '#2D3F89', soft: '#EAECF5', ink: '#1D2A5D' }, // brand blue
  { bar: '#AD2122', soft: '#F7E3E3', ink: '#7A1718' }, // brand red
  { bar: '#0F6B3A', soft: '#DCEFE2', ink: '#0A4D2A' }, // forest
  { bar: '#7A1718', soft: '#F0DADB', ink: '#561011' }, // brand red dark
  { bar: '#4356A0', soft: '#E1E5F1', ink: '#2D3F89' }, // brand blue light
  { bar: '#B8860B', soft: '#F4EAD0', ink: '#7C5B07' }, // amber
  { bar: '#2A6F8F', soft: '#DBE8EF', ink: '#1A4A60' }, // teal blue
  { bar: '#6B3FA0', soft: '#E5DCEF', ink: '#4A2C70' }, // muted violet
];

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash =
      (hash +
        ((hash << 1) +
          (hash << 4) +
          (hash << 7) +
          (hash << 8) +
          (hash << 24))) >>>
      0;
  }
  return hash >>> 0;
}

export function getClassColor(classId: string): ClassColor {
  if (!classId) return PALETTE[0];
  const idx = fnv1a(classId) % PALETTE.length;
  return PALETTE[idx];
}

export const CLASS_COLOR_PALETTE = PALETTE;
