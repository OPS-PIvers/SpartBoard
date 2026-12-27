import { afterEach, describe, expect, it } from 'vitest';
import { collectFaceSnapshot } from '@/scripts/widget-grader/measure/collect';

const rect = (x: number, y: number, w: number, h: number) =>
  ({ left: x, top: y, width: w, height: h }) as DOMRect;

const sized = (el: Element, box: DOMRect, layout: Record<string, number>) => {
  el.getBoundingClientRect = () => box;
  for (const [key, value] of Object.entries(layout))
    Object.defineProperty(el, key, { configurable: true, value });
};

describe('collectFaceSnapshot clipping', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementsFromPoint');
  });

  it('scales the clip box of a clipper inside scaled content', () => {
    document.head.innerHTML =
      '<style>* { overflow-x: visible; overflow-y: visible; }</style>';
    document.body.innerHTML = `
      <div data-draggable-window data-widget-id="w1">
        <div id="clipper" style="overflow-x: hidden; overflow-y: hidden">
          <button type="button" aria-label="Seat"></button>
        </div>
      </div>`;
    const card = document.querySelector('[data-draggable-window]') as Element;
    const clipper = document.getElementById('clipper') as Element;
    const button = document.querySelector('button') as Element;
    sized(card, rect(0, 0, 200, 200), {});
    sized(clipper, rect(0, 0, 200, 200), {
      offsetWidth: 100,
      offsetHeight: 100,
      clientWidth: 100,
      clientHeight: 100,
    });
    sized(button, rect(120, 120, 60, 60), {});
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [button],
    });

    const [control] = collectFaceSnapshot({
      widgetId: 'w1',
      controlSelector: 'button',
      interactiveSelector: 'button',
      dragBlockingSelector: 'button',
      maxHitTests: 10,
      gridCols: 1,
      gridRows: 1,
    }).controls;

    expect(control.clippedByNonScroller).toBe(false);
    expect(control.nonScrollBox).toEqual({ x: 120, y: 120, w: 60, h: 60 });
  });
});
