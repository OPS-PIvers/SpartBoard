import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { PageEditor } from './PageEditor';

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

const scaledCtm = (scale: number) => ({
  a: scale,
  b: 0,
  c: 0,
  d: scale,
  e: 0,
  f: 0,
  inverse: () => ({
    a: 1 / scale,
    b: 0,
    c: 0,
    d: 1 / scale,
    e: 0,
    f: 0,
    multiply: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  }),
});

const TEST_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
  <g class="foreground">
    <rect x="100" y="100" width="200" height="150" fill="#3b82f6"/>
  </g>
</svg>`;

const fire = (target: Element, type: string, props: PointerEventInit): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, ...props }));
};

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('PageEditor — Escape-cancel must not commit stale text via onBlur', () => {
  it('does not call onChange when Escape cancels a modified text placeholder', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <PageEditor tool="text" svg={TEST_SVG} onChange={onChange} />
    );
    await tick();

    const editorDiv = container.querySelector(
      '[data-no-drag="true"] div'
    ) as HTMLElement;
    expect(editorDiv).toBeTruthy();

    act(() => {
      fireEvent.pointerDown(editorDiv, {
        clientX: 400,
        clientY: 300,
        pointerId: 1,
        buttons: 1,
        isPrimary: true,
      });
    });

    const textarea = container.querySelector('textarea');
    expect(textarea).not.toBeNull();
    if (!textarea) return;

    const callsAfterInsert = onChange.mock.calls.length;

    fireEvent.change(textarea, { target: { value: 'Hello' } });

    act(() => {
      fireEvent.keyDown(textarea, { key: 'Escape' });
      fireEvent.blur(textarea);
    });

    expect(onChange.mock.calls.length).toBe(callsAfterInsert);
  });
});

describe('PageEditor — pointerup robustness', () => {
  // Hold the original behind a wrapper so the lint rule against unbound
  // method references doesn't fire on the restore line.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalRelease = Element.prototype.releasePointerCapture;

  afterEach(() => {
    Element.prototype.releasePointerCapture = originalRelease;
  });

  it('completes pointerup even when releasePointerCapture throws NotFoundError', async () => {
    Element.prototype.releasePointerCapture = vi.fn().mockImplementation(() => {
      throw new DOMException('No active pointer', 'NotFoundError');
    });

    const onChange = vi.fn();
    const { container } = render(
      <PageEditor svg={TEST_SVG} onChange={onChange} />
    );
    await tick();

    const rect = container.querySelector('[data-edit-id]');
    if (!rect) throw new Error('PageEditor did not assign edit ids');

    fire(rect, 'pointerdown', {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
      buttons: 1,
      isPrimary: true,
    });
    fire(rect, 'pointermove', {
      clientX: 260,
      clientY: 220,
      pointerId: 1,
      buttons: 1,
      isPrimary: true,
    });
    fire(rect, 'pointerup', {
      clientX: 260,
      clientY: 220,
      pointerId: 1,
      buttons: 0,
      isPrimary: true,
    });

    expect(onChange).toHaveBeenCalled();
  });
});

describe('PageEditor — onChange ref is current immediately after flushSync re-render', () => {
  it('Ctrl+Z calls the NEW onChange after a flushSync prop swap, not the pre-swap one', async () => {
    const fnA = vi.fn();
    const fnB = vi.fn();

    const { container, rerender } = render(
      <PageEditor svg={TEST_SVG} onChange={fnA} />
    );
    await tick();

    const rect = container.querySelector('[data-edit-id]');
    if (!rect)
      throw new Error(
        'PageEditor did not assign edit ids to foreground objects'
      );

    fire(rect, 'pointerdown', {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
      buttons: 1,
      isPrimary: true,
    });
    fire(rect, 'pointermove', {
      clientX: 260,
      clientY: 220,
      pointerId: 1,
      buttons: 1,
      isPrimary: true,
    });
    fire(rect, 'pointerup', {
      clientX: 260,
      clientY: 220,
      pointerId: 1,
      buttons: 0,
      isPrimary: true,
    });

    expect(fnA).toHaveBeenCalled();
    fnA.mockClear();
    fnB.mockClear();

    flushSync(() => {
      rerender(<PageEditor svg={TEST_SVG} onChange={fnB} />);
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
    );

    expect(fnB).toHaveBeenCalled();
    expect(fnA).not.toHaveBeenCalled();
  });
});

describe('PageEditor at zoom scale 2', () => {
  const originalCtm = svgProto.getScreenCTM;

  afterEach(() => {
    svgProto.getScreenCTM = originalCtm;
  });

  const editorSurface = (container: HTMLElement): HTMLElement =>
    container.querySelector('[data-no-drag="true"] div') as HTMLElement;

  it('draws ink at halved (user-space) coordinates', async () => {
    svgProto.getScreenCTM = () =>
      scaledCtm(2) as unknown as ReturnType<typeof originalCtm>;

    const { container } = render(<PageEditor tool="pen" svg={TEST_SVG} />);
    await tick();
    const surface = editorSurface(container);

    act(() => {
      fireEvent.pointerDown(surface, {
        clientX: 200,
        clientY: 300,
        pointerId: 1,
        buttons: 1,
        isPrimary: true,
      });
      fireEvent.pointerMove(surface, {
        clientX: 400,
        clientY: 500,
        pointerId: 1,
        buttons: 1,
        isPrimary: true,
      });
      fireEvent.pointerUp(surface, {
        clientX: 400,
        clientY: 500,
        pointerId: 1,
        buttons: 0,
        isPrimary: true,
      });
    });

    const path = container.querySelector('path[stroke]');
    expect(path?.getAttribute('d')).toBe('M 100 150 L 200 250');
  });

  it('moves a selected object by the halved drag delta', async () => {
    svgProto.getScreenCTM = () =>
      scaledCtm(2) as unknown as ReturnType<typeof originalCtm>;

    const onChange = vi.fn();
    const { container } = render(
      <PageEditor svg={TEST_SVG} onChange={onChange} />
    );
    await tick();

    const rect = container.querySelector('[data-edit-id]');
    if (!rect) throw new Error('PageEditor did not assign edit ids');

    fire(rect, 'pointerdown', {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
      buttons: 1,
      isPrimary: true,
    });
    fire(rect, 'pointermove', {
      clientX: 260,
      clientY: 220,
      pointerId: 1,
      buttons: 1,
      isPrimary: true,
    });

    expect(rect.getAttribute('transform')).toContain('30');
    expect(rect.getAttribute('transform')).toContain('10');

    fire(rect, 'pointerup', {
      clientX: 260,
      clientY: 220,
      pointerId: 1,
      buttons: 0,
      isPrimary: true,
    });
    expect(onChange).toHaveBeenCalled();
  });
});

describe('PageEditor — only claims Ctrl+V while the teacher is working in it', () => {
  const pasteText = (text: string): boolean => {
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', {
      value: { items: [], getData: () => text },
    });
    Object.defineProperty(ev, 'target', { value: document.body });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  };

  it('leaves the paste for the board when nothing has been clicked in it', async () => {
    const onChange = vi.fn();
    render(<PageEditor svg={TEST_SVG} onChange={onChange} />);
    await tick();

    expect(
      pasteText('https://docs.google.com/presentation/d/preso-id/edit')
    ).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes the paste once the teacher clicks into it', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <PageEditor svg={TEST_SVG} onChange={onChange} />
    );
    await tick();

    const editorDiv = container.querySelector(
      '[data-no-drag="true"] div'
    ) as HTMLElement;
    act(() => {
      editorDiv.dispatchEvent(
        new Event('pointerdown', { bubbles: true, cancelable: true })
      );
    });

    expect(pasteText('Lesson objective')).toBe(true);
    expect(onChange).toHaveBeenCalled();
  });

  it('leaves the paste to a dialog open over the page', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <PageEditor svg={TEST_SVG} onChange={onChange} />
    );
    await tick();
    const editorDiv = container.querySelector(
      '[data-no-drag="true"] div'
    ) as HTMLElement;
    act(() => {
      editorDiv.dispatchEvent(
        new Event('pointerdown', { bubbles: true, cancelable: true })
      );
    });

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const inside = document.createElement('button');
    dialog.appendChild(inside);
    document.body.appendChild(dialog);
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', {
      value: { items: [], getData: () => 'Lesson objective' },
    });
    Object.defineProperty(ev, 'target', { value: inside });
    window.dispatchEvent(ev);
    dialog.remove();

    expect(ev.defaultPrevented).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes the paste when the canvas is reached by keyboard', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <PageEditor svg={TEST_SVG} onChange={onChange} />
    );
    await tick();

    const editorDiv = container.querySelector(
      '[data-no-drag="true"] div'
    ) as HTMLElement;
    act(() => {
      editorDiv.focus();
    });

    expect(pasteText('Lesson objective')).toBe(true);
    expect(onChange).toHaveBeenCalled();
  });

  it('keeps the paste across a page turn that remounts the editor', async () => {
    const onChange = vi.fn();
    const widget = document.createElement('div');
    widget.setAttribute('data-widget-id', 'notebook-1');
    document.body.appendChild(widget);

    const pageButton = document.createElement('button');
    widget.appendChild(pageButton);

    const { rerender } = render(
      <PageEditor svg={TEST_SVG} onChange={onChange} />,
      {
        container: widget.appendChild(document.createElement('div')),
      }
    );
    await tick();

    act(() => {
      pageButton.focus();
      pageButton.dispatchEvent(
        new Event('pointerdown', { bubbles: true, cancelable: true })
      );
    });

    rerender(<PageEditor key="page-2" svg={TEST_SVG} onChange={onChange} />);
    await tick();

    expect(pasteText('Lesson objective')).toBe(true);
    expect(onChange).toHaveBeenCalled();

    document.body.removeChild(widget);
  });

  it('leaves Ctrl+Z for the board when nothing has been clicked in it', async () => {
    render(<PageEditor svg={TEST_SVG} onChange={vi.fn()} />);
    await tick();

    const ev = new KeyboardEvent('keydown', {
      key: 'z',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(false);
  });

  it('takes Ctrl+Z once the teacher clicks into it', async () => {
    const { container } = render(
      <PageEditor svg={TEST_SVG} onChange={vi.fn()} />
    );
    await tick();

    const editorDiv = container.querySelector(
      '[data-no-drag="true"] div'
    ) as HTMLElement;
    act(() => {
      editorDiv.dispatchEvent(
        new Event('pointerdown', { bubbles: true, cancelable: true })
      );
    });

    const ev = new KeyboardEvent('keydown', {
      key: 'z',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
  });

  it('hands the paste back after a click outside the notebook', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <PageEditor svg={TEST_SVG} onChange={onChange} />
    );
    await tick();

    const editorDiv = container.querySelector(
      '[data-no-drag="true"] div'
    ) as HTMLElement;
    act(() => {
      editorDiv.dispatchEvent(
        new Event('pointerdown', { bubbles: true, cancelable: true })
      );
    });
    act(() => {
      document.body.dispatchEvent(
        new Event('pointerdown', { bubbles: true, cancelable: true })
      );
    });

    expect(
      pasteText('https://docs.google.com/presentation/d/preso-id/edit')
    ).toBe(false);
  });
});
