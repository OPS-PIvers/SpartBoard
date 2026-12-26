// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareImageForUpload } from './guidedLearningMedia';

const chunk = (name: string, length: number) => {
  const bytes = new Uint8Array(length + 12);
  new DataView(bytes.buffer).setUint32(0, length);
  bytes.set(new TextEncoder().encode(name), 4);
  return bytes;
};

const pngFile = (chunks: string[]) =>
  new File(
    [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      ...chunks.map((name) => chunk(name, name === 'IHDR' ? 13 : 8)),
      new Uint8Array(700 * 1024),
    ],
    'a.png',
    { type: 'image/png' }
  );

const webpFile = (flags: number) => {
  const head = new Uint8Array(30);
  const text = new TextEncoder();
  head.set(text.encode('RIFF'), 0);
  head.set(text.encode('WEBPVP8X'), 8);
  head[20] = flags;
  return new File([head, new Uint8Array(700 * 1024)], 'a.webp', {
    type: 'image/webp',
  });
};

const stubCanvas = () => {
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 800;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
  );
  URL.createObjectURL = vi.fn(() => 'blob:a');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob(['still'], { type: 'image/webp' }))
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('prepareImageForUpload with animated pictures', () => {
  it.each([
    ['animated PNG', pngFile(['IHDR', 'acTL', 'IDAT'])],
    ['animated WebP', webpFile(0x02)],
  ])('keeps an %s as it is', async (_label, file) => {
    stubCanvas();
    await expect(prepareImageForUpload(file)).resolves.toBe(file);
  });

  it.each([
    ['PNG', pngFile(['IHDR', 'IDAT'])],
    ['WebP', webpFile(0)],
  ])('still shrinks a large still %s', async (_label, file) => {
    stubCanvas();
    const out = await prepareImageForUpload(file);
    expect(out.size).toBeLessThan(file.size);
  });
});
