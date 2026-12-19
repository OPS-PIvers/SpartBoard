export type RasterType =
  'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';

const ascii = (bytes: Uint8Array, from: number, text: string): boolean =>
  Array.from(text).every((ch, i) => bytes[from + i] === ch.charCodeAt(0));

const SIGNATURES: readonly [RasterType, (b: Uint8Array) => boolean][] = [
  [
    'image/png',
    (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  ],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => ascii(b, 0, 'GIF8')],
  ['image/webp', (b) => ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')],
];

const RASTER_TYPES: ReadonlySet<string> = new Set(SIGNATURES.map(([t]) => t));

export function rasterTypeOf(bytes: Uint8Array): RasterType | null {
  for (const [type, matches] of SIGNATURES) if (matches(bytes)) return type;
  return null;
}

export function isRasterType(type: string): type is RasterType {
  return RASTER_TYPES.has(type.toLowerCase());
}

export async function verifiedRaster(
  blob: Blob
): Promise<{ blob: Blob; contentType: RasterType } | null> {
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const contentType = rasterTypeOf(head);
  return contentType
    ? { blob: new Blob([blob], { type: contentType }), contentType }
    : null;
}

export function rasterPreviewUrl(blob: Blob): string | undefined {
  return isRasterType(blob.type) ? URL.createObjectURL(blob) : undefined;
}

export function ownEntry<T>(
  table: Readonly<Record<string, T>>,
  key: string
): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

export function isActiveDocumentType(type: string): boolean {
  return /svg|html|xml/i.test(type);
}
