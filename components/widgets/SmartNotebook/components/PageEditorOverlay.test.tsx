import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import '@/i18n';
import { PageEditorOverlay } from './PageEditorOverlay';

vi.mock('@/components/common/imagePicker/ImagePicker', () => ({
  ImagePicker: () => null,
}));

const svgProto = SVGElement.prototype as unknown as {
  getBBox: () => DOMRect;
  getScreenCTM: () => null;
  getCTM: () => null;
};
svgProto.getBBox = () => new DOMRect(0, 0, 0, 0);
svgProto.getScreenCTM = () => null;
svgProto.getCTM = () => null;
if (typeof (globalThis as { DOMMatrix?: unknown }).DOMMatrix !== 'function') {
  class StubMatrix {
    a = 1;
    b = 0;
    c = 0;
    d = 1;
    e = 0;
    f = 0;
    translateSelf(tx = 0, ty = 0) {
      this.e += this.a * tx + this.c * ty;
      this.f += this.b * tx + this.d * ty;
      return this;
    }
    scaleSelf(sx = 1, sy = sx) {
      this.a *= sx;
      this.b *= sx;
      this.c *= sy;
      this.d *= sy;
      return this;
    }
    multiply(o: StubMatrix) {
      const m = new StubMatrix();
      m.a = this.a * o.a + this.c * o.b;
      m.b = this.b * o.a + this.d * o.b;
      m.c = this.a * o.c + this.c * o.d;
      m.d = this.b * o.c + this.d * o.d;
      m.e = this.a * o.e + this.c * o.f + this.e;
      m.f = this.b * o.e + this.d * o.f + this.f;
      return m;
    }
    inverse() {
      const det = this.a * this.d - this.b * this.c;
      const m = new StubMatrix();
      if (!det) return m;
      m.a = this.d / det;
      m.b = -this.b / det;
      m.c = -this.c / det;
      m.d = this.a / det;
      m.e = (this.c * this.f - this.d * this.e) / det;
      m.f = (this.b * this.e - this.a * this.f) / det;
      return m;
    }
    rotateSelf() {
      return this;
    }
  }
  (globalThis as { DOMMatrix?: unknown }).DOMMatrix = StubMatrix;
}

const page = (name: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text id="t">${name}</text></svg>`;

const overlay = (
  over: Partial<React.ComponentProps<typeof PageEditorOverlay>>
) => (
  <PageEditorOverlay
    title="Fractions"
    activeNotebookId="nb"
    pageUrls={['https://s/one', 'https://s/two']}
    pageKey="nb/one.svg"
    cachedSvg={null}
    currentPage={0}
    saveStatus="idle"
    onEditChange={() => undefined}
    onPageChange={() => undefined}
    onPresent={() => undefined}
    onClose={() => undefined}
    {...over}
  />
);

describe('PageEditorOverlay', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(new Response(page(url.split('/').pop() ?? '')))
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads the next page into the editor when the open page is deleted', async () => {
    const { container, rerender } = render(overlay({}));
    await waitFor(() => expect(container).toHaveTextContent('one'));

    rerender(overlay({ pageUrls: ['https://s/two'], pageKey: 'nb/two.svg' }));

    await waitFor(() =>
      expect(container.querySelector('#t')).toHaveTextContent('two')
    );
    expect(container).not.toHaveTextContent('one');
  });

  it('keeps the open editor when a save gives the page a new link', async () => {
    const { container, rerender } = render(overlay({}));
    await waitFor(() => expect(container.querySelector('#t')).not.toBeNull());
    const before = container.querySelector('#t');

    rerender(overlay({ pageUrls: ['https://s/one?v=2', 'https://s/two'] }));

    expect(container.querySelector('#t')).toBe(before);
  });
});
