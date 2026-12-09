import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  copyElementImage,
  copyImageRatio,
  MAX_COPY_SIDE,
  shadowPad,
} from './copyElementImage';

vi.mock('html-to-image', () => ({
  toBlob: vi.fn().mockResolvedValue(new Blob(['png'], { type: 'image/png' })),
}));
vi.mock('@/components/tours/snapshotFonts', () => ({
  snapshotFontEmbedCss: vi.fn().mockResolvedValue(''),
}));

describe('copyImageRatio', () => {
  it('copies small pieces at 4x', () => {
    expect(copyImageRatio(120, 40)).toBe(4);
  });
  it('keeps a large frame within the longest side', () => {
    const r = copyImageRatio(1920, 1080);
    expect(Math.floor(1920 * r)).toBeLessThanOrEqual(MAX_COPY_SIDE);
  });
});

describe('shadowPad', () => {
  it('is zero without a shadow', () => {
    expect(shadowPad('none')).toBe(0);
    expect(shadowPad('')).toBe(0);
  });
  it('leaves room for a shadow', () => {
    expect(shadowPad('rgba(0, 0, 0, 0.1) 0px 4px 6px -1px')).toBe(9);
  });
  it('takes the largest of several shadows', () => {
    expect(
      shadowPad(
        'rgba(45, 63, 137, 0.3) 0px 10px 15px -3px, rgba(45, 63, 137, 0.3) 0px 4px 6px -4px'
      )
    ).toBe(22);
  });
  it('ignores inset shadows', () => {
    expect(shadowPad('rgb(0, 0, 0) 0px 0px 0px 2px inset')).toBe(0);
  });
});

describe('copyElementImage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says no when the browser cannot copy images', async () => {
    vi.stubGlobal('ClipboardItem', undefined);
    expect(await copyElementImage(document.createElement('div'))).toBe(false);
  });

  it('writes one PNG to the clipboard', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    class FakeItem {
      constructor(public items: Record<string, Promise<Blob>>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeItem);
    vi.stubGlobal('navigator', { clipboard: { write } });
    expect(await copyElementImage(document.createElement('div'))).toBe(true);
    const [items] = write.mock.calls[0] as [FakeItem[]];
    expect(Object.keys(items[0].items)).toEqual(['image/png']);
    await expect(items[0].items['image/png']).resolves.toBeInstanceOf(Blob);
  });
});
