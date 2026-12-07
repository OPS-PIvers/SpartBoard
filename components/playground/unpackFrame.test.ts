import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SketchFrame, SketchPiece } from '@/types/sketch';
import {
  findUnpackLayers,
  findWidgetRoot,
  settleMotion,
  unpackFrame,
} from './unpackFrame';

vi.mock('@/utils/copyIndex', () => ({
  loadCopyIndex: () =>
    Promise.resolve({ match: () => ({ source: 'new' as const }) }),
}));
vi.mock('@/utils/widgetSourceFile', () => ({
  widgetSourceFile: () => Promise.resolve('components/widgets/Quiz.tsx'),
}));

const rectOf = (el: Element | null): DOMRect => {
  const raw = el?.getAttribute?.('data-r');
  const [x, y, w, h] = raw ? raw.split(',').map(Number) : [0, 0, 0, 0];
  return {
    x,
    y,
    left: x,
    top: y,
    width: w,
    height: h,
    right: x + w,
    bottom: y + h,
    toJSON: () => ({}),
  };
};

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      return rectOf(this);
    }
  );
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      return rectOf(this.startContainer.parentElement);
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const frame = (view?: string): SketchFrame =>
  ({
    id: 'f1',
    name: 'Frame 1',
    x: 0,
    y: 0,
    w: 760,
    h: 520,
    showChrome: true,
    content: {
      kind: 'widget',
      widgetType: 'quiz',
      fixture: 'typical',
      ...(view ? { view } : {}),
    },
  }) as unknown as SketchFrame;

// The page the working widget iframe renders: the board, then what React portals onto body.
const page = (
  inner: string,
  portals = '',
  { view = 'library', ready = true } = {}
) => {
  document.body.innerHTML = `
    <div id="root" data-r="0,0,760,520">
      <div data-playground-widget-root data-playground-view="${view}" data-r="0,0,760,520">${inner}${ready ? '<span hidden data-playground-scene-ready></span>' : ''}</div>
      <div data-toast-stack data-r="736,24,0,0"></div>
      <div role="status" data-r="-1,519,1,1"></div>
    </div>
    <script></script>
    ${portals}`;
};

const WINDOW = `<div data-draggable-window class="bg-white rounded-xl" data-r="24,56,692,369">
  <span data-r="40,70,100,20">Unit 1 checkpoint</span>
</div>`;

const rootOf = (doc: Document): HTMLElement => {
  const root = findWidgetRoot(doc);
  if (!root) throw new Error('no root');
  return root;
};

const texts = (pieces: SketchPiece[]) =>
  pieces.flatMap((p) => (p.kind === 'text' ? [p.text] : []));

const topLevel = (pieces: SketchPiece[]) =>
  pieces.filter((p) => p.parentId === null).sort((a, b) => a.order - b.order);

describe('unpackFrame after a View change', () => {
  it('reads a view inside the widget window, such as the Library', async () => {
    page(WINDOW);
    const out = await unpackFrame(frame('library'), document);
    expect(texts(out.pieces)).toContain('Unit 1 checkpoint');
    const [win] = topLevel(out.pieces);
    expect({ x: win.x, y: win.y, w: win.w, h: win.h }).toEqual({
      x: 24,
      y: 56,
      w: 692,
      h: 369,
    });
  });

  it('reads a view that fills the page, such as Student view', async () => {
    page(`<div data-playground-page class="bg-white" data-r="0,0,760,520">
      <h1 data-r="20,20,200,30">Question 1 of 10</h1>
    </div>`);
    expect(findWidgetRoot(document)?.hasAttribute('data-playground-page')).toBe(
      true
    );
    const out = await unpackFrame(frame('student'), document);
    expect(texts(out.pieces)).toContain('Question 1 of 10');
    const [root] = topLevel(out.pieces);
    expect({ x: root.x, y: root.y, w: root.w, h: root.h }).toEqual({
      x: 0,
      y: 0,
      w: 760,
      h: 520,
    });
  });

  it('keeps a dialog over the window, such as Assign, on top of it', async () => {
    page(
      WINDOW,
      `<div role="dialog" class="bg-slate-900/40" data-r="0,0,760,520">
        <div class="bg-white rounded-2xl" data-r="92,26,576,468">
          <h2 data-r="110,40,200,24">Assign quiz</h2>
        </div>
      </div>`
    );
    const out = await unpackFrame(frame('assign'), document);
    expect(texts(out.pieces)).toEqual(
      expect.arrayContaining(['Unit 1 checkpoint', 'Assign quiz'])
    );
    const tops = topLevel(out.pieces);
    expect(tops).toHaveLength(2);
    expect(tops.map((p) => p.order)).toEqual([0, 1]);
    expect({ x: tops[1].x, y: tops[1].y }).toEqual({ x: 0, y: 0 });
    const heading = out.pieces.find(
      (p) => p.kind === 'text' && p.text === 'Assign quiz'
    );
    expect(heading?.parentId).not.toBeNull();
    expect(out.pieces.find((p) => p.id === heading?.parentId)).toMatchObject({
      x: 92,
      y: 26,
    });
  });

  it('reads the toolbar and settings drawer that sit outside the window', async () => {
    page(
      WINDOW,
      `<div data-tour="widget.toolbar" class="bg-white rounded-lg" data-r="158,8,425,40">
         <button data-r="170,15,60,26">Edit</button>
       </div>
       <div role="dialog" class="bg-white" data-r="0,260,760,260">
         <h2 data-r="16,277,63,20">Settings</h2>
       </div>`
    );
    const layers = findUnpackLayers(document, rootOf(document));
    expect(layers).toHaveLength(3);
    const out = await unpackFrame(frame(), document);
    expect(texts(out.pieces)).toEqual(
      expect.arrayContaining(['Unit 1 checkpoint', 'Edit', 'Settings'])
    );
    const tops = topLevel(out.pieces);
    expect(tops.map((p) => [p.x, p.y])).toEqual([
      [24, 56],
      [158, 8],
      [0, 260],
    ]);
  });

  it('leaves out empty helpers such as the toast stack', () => {
    page(WINDOW);
    const layers = findUnpackLayers(document, rootOf(document));
    expect(layers).toEqual([findWidgetRoot(document)]);
  });

  it('reads the page inside the Frame iframe, which has its own window', () => {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument as Document;
    const win = iframe.contentWindow as unknown as typeof globalThis;
    vi.spyOn(win.Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        return rectOf(this);
      }
    );
    doc.body.innerHTML = `<div id="root" data-r="0,0,760,520">
      <div data-playground-widget-root data-r="0,0,760,520">${WINDOW}</div>
    </div>
    <div role="dialog" class="bg-white" data-r="92,26,576,468"><h2 data-r="110,40,200,24">Assign quiz</h2></div>`;
    const layers = findUnpackLayers(doc, rootOf(doc));
    expect(layers).toHaveLength(2);
  });

  it('waits for a View to finish loading', async () => {
    page(WINDOW, '', { ready: false });
    await expect(unpackFrame(frame('library'), document)).rejects.toThrow(
      'not finished loading'
    );
  });

  it('leaves out a toast and a layer still fading in', () => {
    page(
      WINDOW,
      `<div role="dialog" style="opacity: 0" data-r="0,260,760,260"><h2 data-r="16,277,63,20">Settings</h2></div>`
    );
    const stack = document.querySelector('[data-toast-stack]') as HTMLElement;
    stack.setAttribute('data-r', '500,24,220,60');
    stack.innerHTML = '<div data-r="500,24,220,60">Saved</div>';
    expect(findUnpackLayers(document, rootOf(document))).toEqual([
      rootOf(document),
    ]);
  });
});

describe('settleMotion', () => {
  const anim = (endTime: number) => ({
    effect: { getComputedTiming: () => ({ endTime }) },
    finish: vi.fn(),
    cancel: vi.fn(),
  });

  it('ends transitions and stops looping animations, so parts are read at rest', () => {
    const transition = anim(300);
    const loop = anim(Infinity);
    const doc = {
      getAnimations: () => [transition, loop],
    } as unknown as Document;
    settleMotion(doc);
    expect(transition.finish).toHaveBeenCalled();
    expect(transition.cancel).not.toHaveBeenCalled();
    expect(loop.cancel).toHaveBeenCalled();
    expect(loop.finish).not.toHaveBeenCalled();
  });

  it('does nothing where the page has no animation list', () => {
    expect(() => settleMotion({} as Document)).not.toThrow();
  });
});
