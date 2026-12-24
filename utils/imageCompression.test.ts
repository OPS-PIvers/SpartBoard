import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compressImageForUpload,
  MAX_BACKGROUND_IMAGE_DIMENSION,
  REENCODE_THRESHOLD_BYTES,
} from './imageCompression';

const BIG = REENCODE_THRESHOLD_BYTES + 1;

const png = (chunks: string[]) => {
  const bytes = new Uint8Array(BIG);
  bytes.set([0x89, ...[...'PNG\r\n\x1a\n'].map((c) => c.charCodeAt(0))]);
  chunks.forEach((type, i) => {
    bytes.set(
      [...type].map((c) => c.charCodeAt(0)),
      12 + i * 12
    );
  });
  return bytes;
};

const fileOf = (name: string, type: string, size = BIG) =>
  new File([new Uint8Array(size)], name, { type });

let dimensions = { width: 4000, height: 2000 };
let encoded: Record<string, number> = {};
let webpSupported = true;
let drawn: { width: number; height: number }[] = [];

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = dimensions.width;
  naturalHeight = dimensions.height;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

beforeEach(() => {
  dimensions = { width: 4000, height: 2000 };
  encoded = { 'image/webp': 1000, 'image/jpeg': 2000, 'image/png': 3000 };
  webpSupported = true;
  drawn = [];
  vi.stubGlobal('Image', FakeImage);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string
  ) {
    drawn.push({ width: this.width, height: this.height });
    const out =
      type === 'image/webp' && !webpSupported ? 'image/png' : String(type);
    callback(new Blob([new Uint8Array(encoded[out])], { type: out }));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('compressImageForUpload', () => {
  it('re-encodes a large photo to a smaller WebP within 2560px', async () => {
    const out = await compressImageForUpload(fileOf('photo.jpg', 'image/jpeg'));
    expect(out.type).toBe('image/webp');
    expect(out.name).toBe('photo.webp');
    expect(drawn[0]).toEqual({ width: 2560, height: 1280 });
  });

  it.each([
    ['image/jpg', 'a.jpg'],
    ['image/pjpeg', 'a'],
    ['application/octet-stream', 'a.jpeg'],
    ['', 'a.JPG'],
  ])('treats %s named %s as a photo', async (type, name) => {
    expect((await compressImageForUpload(fileOf(name, type))).type).toBe(
      'image/webp'
    );
  });

  it.each(['image/png', 'image/webp'])(
    'leaves a %s that needs no resize alone',
    async (type) => {
      dimensions = { width: 2560, height: 1000 };
      const file = fileOf('a.img', type);
      expect(await compressImageForUpload(file)).toBe(file);
      expect(drawn).toHaveLength(0);
    }
  );

  it.each(['image/png', 'image/x-ms-bmp'])(
    'resizes a large %s without lossy encoding',
    async (type) => {
      const out = await compressImageForUpload(fileOf('art.img', type));
      expect(out.type).toBe('image/png');
      expect(out.name).toBe('art.png');
      expect(drawn[0]).toEqual({ width: 2560, height: 1280 });
    }
  );

  it('resizes a large WebP as WebP', async () => {
    const out = await compressImageForUpload(fileOf('a.webp', 'image/webp'));
    expect(out.type).toBe('image/webp');
    expect(out.size).toBe(1000);
    expect(drawn[0]).toEqual({ width: 2560, height: 1280 });
  });

  it('keeps a resized WebP as PNG where WebP cannot be encoded', async () => {
    webpSupported = false;
    const out = await compressImageForUpload(fileOf('a.webp', 'image/webp'));
    expect(out.type).toBe('image/png');
  });

  it('allows a larger long side for backgrounds', async () => {
    await compressImageForUpload(fileOf('bg.jpg', 'image/jpeg'), {
      maxDimension: MAX_BACKGROUND_IMAGE_DIMENSION,
    });
    expect(drawn[0]).toEqual({ width: 3840, height: 1920 });
  });

  it('never upscales', async () => {
    dimensions = { width: 800, height: 600 };
    await compressImageForUpload(fileOf('a.jpg', 'image/jpeg'));
    expect(drawn[0]).toEqual({ width: 800, height: 600 });
  });

  it('releases the canvas after encoding', async () => {
    const canvases: HTMLCanvasElement[] = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const element = create(tag);
      if (element instanceof HTMLCanvasElement) canvases.push(element);
      return element;
    });
    await compressImageForUpload(fileOf('a.jpg', 'image/jpeg'));
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[0, 0]]);
  });

  it.each([
    ['anim.gif', 'image/gif'],
    ['mistyped.png', 'image/gif'],
    ['art.svg', 'image/svg+xml'],
    ['clip.mp4', 'video/mp4'],
    ['doc.pdf', 'application/pdf'],
    ['photo.heic', 'image/heic'],
  ])('leaves %s alone', async (name, type) => {
    const file = fileOf(name, type);
    expect(await compressImageForUpload(file)).toBe(file);
    expect(drawn).toHaveLength(0);
  });

  it('leaves an already small file alone', async () => {
    const file = fileOf('s.jpg', 'image/jpeg', REENCODE_THRESHOLD_BYTES);
    expect(await compressImageForUpload(file)).toBe(file);
    expect(drawn).toHaveLength(0);
  });

  it('keeps the original when the re-encode is not smaller', async () => {
    encoded['image/webp'] = BIG;
    const file = fileOf('a.jpg', 'image/jpeg');
    expect(await compressImageForUpload(file)).toBe(file);
  });

  it('leaves an animated PNG alone and resizes a still one', async () => {
    const animated = new File([png(['IHDR', 'acTL', 'IDAT'])], 'a.png', {
      type: 'image/png',
    });
    expect(await compressImageForUpload(animated)).toBe(animated);
    const still = new File([png(['IHDR', 'IDAT'])], 'b.png', {
      type: 'image/png',
    });
    expect((await compressImageForUpload(still)).size).toBe(3000);
  });

  it('leaves an animated WebP alone', async () => {
    const bytes = new Uint8Array(BIG);
    bytes.set([...'RIFF\0\0\0\0WEBPVP8X'].map((c) => c.charCodeAt(0)));
    bytes[20] = 0x02;
    const file = new File([bytes], 'a.webp', { type: 'image/webp' });
    expect(await compressImageForUpload(file)).toBe(file);
  });

  it('falls back to JPEG where WebP cannot be encoded', async () => {
    webpSupported = false;
    const out = await compressImageForUpload(fileOf('p.jpg', 'image/jpeg'));
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('p.jpg');
  });
});
