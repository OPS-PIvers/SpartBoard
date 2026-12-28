const ascii = (bytes: Uint8Array, offset: number, text: string): boolean =>
  [...text].every((char, i) => bytes[offset + i] === char.charCodeAt(0));

function isAnimatedPng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    if (ascii(bytes, offset + 4, 'acTL')) return true;
    if (ascii(bytes, offset + 4, 'IDAT')) return false;
    offset += view.getUint32(offset) + 12;
  }
  return false;
}

const isAnimatedWebp = (bytes: Uint8Array): boolean =>
  ascii(bytes, 8, 'WEBP') &&
  ascii(bytes, 12, 'VP8X') &&
  (bytes[20] & 0x02) !== 0;

export async function isAnimatedImage(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ascii(bytes, 1, 'PNG')) return isAnimatedPng(bytes);
  return ascii(bytes, 0, 'RIFF') && isAnimatedWebp(bytes);
}
