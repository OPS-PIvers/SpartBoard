/**
 * Imported pictures take their type from their bytes. An SVG or HTML file
 * typed as itself and opened from a blob URL runs script in the app's
 * origin, so only PNG, JPEG, GIF and WebP bytes may become a picture.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  isActiveDocumentType,
  ownEntry,
  rasterPreviewUrl,
  rasterTypeOf,
  verifiedRaster,
} from '@/utils/quizDocumentImport/rasterPicture';

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SVG = enc(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
);

describe('rasterTypeOf', () => {
  it('names each raster type from its signature', () => {
    expect(rasterTypeOf(PNG)).toBe('image/png');
    expect(rasterTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'image/jpeg'
    );
    expect(rasterTypeOf(enc('GIF89a'))).toBe('image/gif');
    expect(rasterTypeOf(enc('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });

  it('refuses SVG, HTML, XML and empty bytes', () => {
    expect(rasterTypeOf(SVG)).toBeNull();
    expect(rasterTypeOf(enc('<html><script>alert(1)</script>'))).toBeNull();
    expect(rasterTypeOf(enc('<?xml version="1.0"?><svg/>'))).toBeNull();
    expect(rasterTypeOf(new Uint8Array())).toBeNull();
  });
});

describe('verifiedRaster', () => {
  it('re-types a picture from its bytes, whatever it claimed', async () => {
    const out = await verifiedRaster(
      new Blob([PNG], { type: 'image/svg+xml' })
    );
    expect(out?.contentType).toBe('image/png');
    expect(out?.blob.type).toBe('image/png');
  });

  it('gives nothing for an SVG, even one claiming to be a PNG', async () => {
    expect(
      await verifiedRaster(new Blob([SVG], { type: 'image/png' }))
    ).toBeNull();
  });
});

describe('rasterPreviewUrl', () => {
  afterEach(() => vi.restoreAllMocks());

  it('makes no object URL for an SVG blob', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    expect(rasterPreviewUrl(new Blob([SVG], { type: 'image/svg+xml' }))).toBe(
      undefined
    );
    expect(rasterPreviewUrl(new Blob([SVG]))).toBe(undefined);
    expect(create).not.toHaveBeenCalled();
    expect(rasterPreviewUrl(new Blob([PNG], { type: 'image/png' }))).toBe(
      'blob:x'
    );
  });
});

describe('ownEntry', () => {
  it('ignores inherited names such as constructor', () => {
    const table: Record<string, string> = { png: 'image/png' };
    expect(ownEntry(table, 'png')).toBe('image/png');
    expect(ownEntry(table, 'constructor')).toBeUndefined();
    expect(ownEntry(table, '__proto__')).toBeUndefined();
    expect(ownEntry(table, 'toString')).toBeUndefined();
  });
});

describe('isActiveDocumentType', () => {
  it('flags SVG, HTML and XML types only', () => {
    expect(isActiveDocumentType('image/svg+xml')).toBe(true);
    expect(isActiveDocumentType('text/html')).toBe(true);
    expect(isActiveDocumentType('application/xhtml+xml')).toBe(true);
    expect(isActiveDocumentType('image/png')).toBe(false);
    expect(isActiveDocumentType('')).toBe(false);
  });
});
