import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SketchFrame } from '@/types/sketch';
import { COMPONENT_FRAME_ID } from '@/types/sketch';
import { pieceMarker } from '@/utils/pieceMarker';
import { partsFromElement, swapForParts } from './takeApart';
import { frameClipPath } from './frameClip';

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
afterEach(() => vi.restoreAllMocks());

const mount = (html: string): HTMLElement => {
  document.body.innerHTML = html;
  return document.querySelector('[data-root]') as HTMLElement;
};

const frame = (widget: boolean): SketchFrame =>
  ({
    id: 'f1',
    name: 'Frame',
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    content: widget
      ? { kind: 'widget', widgetType: 'scoreboard', fixture: 'typical' }
      : { kind: 'shell', shell: 'blank' },
  }) as SketchFrame;

const menu = {
  kind: 'component' as const,
  component: 'OverflowMenuPanel',
  props: {},
};

const markerAttrs = (component: string) =>
  Object.entries(pieceMarker(component, {}))
    .map(([k, v]) => `${k}='${String(v)}'`)
    .join(' ');

const html = () => `
  <div data-root data-r="0,0,200,100">
    <div data-r="0,0,200,100">
      <div ${markerAttrs('OverflowMenuPanel')} class="bg-white rounded-lg shadow-lg" data-r="10,10,180,80">
        <div class="flex items-center gap-2" data-r="18,18,120,20">
          <span data-r="18,18,60,20">Edit</span>
        </div>
        <div class="flex items-center gap-2" data-r="18,46,120,20">
          <span data-r="18,46,80,20">Duplicate</span>
        </div>
      </div>
    </div>
  </div>`;

describe('partsFromElement', () => {
  it('turns a component into one named group of editable Pieces', () => {
    const parts = partsFromElement(mount(html()), menu, frame(false), 1, false);
    expect(parts).not.toBeNull();
    const pieces = parts?.pieces ?? [];
    const roots = pieces.filter((p) => p.parentId === null);
    expect(roots).toHaveLength(1);
    expect(roots[0].name).toBe('Menu');
    expect(roots[0].x).toBe(10);
    expect(roots[0].y).toBe(10);
    expect(pieces.every((p) => p.frameId === COMPONENT_FRAME_ID)).toBe(true);
    const words = pieces.flatMap((p) => (p.kind === 'text' ? [p.text] : []));
    expect(words).toEqual(expect.arrayContaining(['Edit', 'Duplicate']));
    expect(pieces.some((p) => p.kind === 'component')).toBe(false);
    // A plain Frame has no widget to point back to.
    expect(pieces.some((p) => p.origin)).toBe(false);
  });

  it('never ties the new Pieces to a spot on the live widget', () => {
    const parts = partsFromElement(mount(html()), menu, frame(true), 2, false);
    const pieces = parts?.pieces ?? [];
    expect(pieces.length).toBeGreaterThan(2);
    expect(pieces.some((p) => p.origin?.path ?? p.origin?.at)).toBe(false);
    expect(
      pieces.some(
        (p) => p.origin?.file === 'components/common/OverflowMenuPanel.tsx'
      )
    ).toBe(true);
    // Zoomed canvas pixels come back as design pixels.
    const root = pieces.find((p) => p.parentId === null);
    expect(root?.x).toBe(5);
    expect(root?.w).toBe(90);
  });
});

describe('swapForParts', () => {
  const card = {
    id: 'card',
    frameId: 'f1',
    parentId: null,
    order: 0,
    x: 40,
    y: 50,
    w: 200,
    h: 100,
    kind: 'component' as const,
    component: 'Card',
    props: {},
    name: 'Team card',
    link: { frameId: 'f2', open: 'page' as const },
  };
  const inner = {
    id: 'inner',
    frameId: 'f1',
    parentId: 'card',
    order: 0,
    x: 30,
    y: 20,
    w: 50,
    h: 20,
    kind: 'text' as const,
    text: 'Owls',
    copy: { source: 'new' as const },
  };
  const parts = {
    pieces: [
      {
        id: 'r',
        frameId: COMPONENT_FRAME_ID,
        parentId: null,
        order: 0,
        x: 10,
        y: 5,
        w: 180,
        h: 90,
        kind: 'box' as const,
        name: 'Card',
      },
    ],
  };

  it('keeps the Pieces inside, the name and the link', () => {
    const s = {
      pieces: [card, inner],
      frames: [],
      instructions: [],
    } as unknown as Parameters<typeof swapForParts>[0];
    const r = swapForParts(s, 'card', parts);
    expect(r?.ids).toHaveLength(1);
    const root = r?.sketch.pieces.find((p) => p.id === r.ids[0]);
    expect(root).toMatchObject({ x: 50, y: 55, name: 'Team card' });
    expect(root?.link).toEqual(card.link);
    const kid = r?.sketch.pieces.find((p) => p.id === 'inner');
    // Same spot on screen, now inside the new box.
    expect(kid).toMatchObject({ parentId: root?.id, x: 20, y: 15 });
    expect(r?.sketch.pieces.some((p) => p.id === 'card')).toBe(false);
  });
});

describe('frameClipPath', () => {
  const box = { w: 300, h: 200, radius: 12 };
  it('clips a Piece inside the Frame to its corners', () => {
    expect(frameClipPath({ x: 0, y: 0, w: 300, h: 40 }, box)).toBe(
      'inset(0px 0px -160px 0px round 12px)'
    );
  });
  it('lets a Piece hanging past the Frame show whole', () => {
    expect(
      frameClipPath({ x: 200, y: 150, w: 176, h: 138 }, box)
    ).toBeUndefined();
    expect(
      frameClipPath({ x: 200, y: 150, w: 176, h: 138 }, { ...box, all: true })
    ).toBe('inset(-150px 76px 88px -200px round 12px)');
  });
});
