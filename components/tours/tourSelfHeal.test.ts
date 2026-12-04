import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tourAttr, tourTypeAttr } from '@/config/tourAnchors';
import { healAnchor, remainingClicks } from './tourSelfHeal';

describe('tour self-heal', () => {
  it('starts from the deepest opener on screen', () => {
    const shown = new Set(['a', 'b']);
    expect(remainingClicks(['a', 'b', 'c'], (r) => shown.has(r))).toEqual([
      'b',
      'c',
    ]);
    expect(remainingClicks(['x', 'y'], () => false)).toBeNull();
  });

  describe('replaying a route', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(
        HTMLElement.prototype,
        'getBoundingClientRect'
      ).mockImplementation(function (this: HTMLElement) {
        return new DOMRect(10, 10, this.hidden ? 0 : 40, this.hidden ? 0 : 40);
      });
      const menu = document.createElement('div');
      menu.hidden = true;
      const item = document.createElement('button');
      Object.entries(tourAttr('library.search')).forEach(([k, v]) =>
        item.setAttribute(k, String(v))
      );
      menu.append(item);
      const opener = document.createElement('button');
      Object.entries(tourAttr('sidebar.boards')).forEach(([k, v]) =>
        opener.setAttribute(k, String(v))
      );
      opener.addEventListener('click', () => {
        menu.hidden = false;
      });
      document.body.append(opener, menu);
    });
    afterEach(() => {
      document.body.innerHTML = '';
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('clicks the opener and resolves once the control shows', async () => {
      const done = healAnchor(
        'library.search',
        () => [{ path: ['sidebar.boards'] }],
        {},
        new AbortController().signal
      );
      await vi.advanceTimersByTimeAsync(1000);
      await expect(done).resolves.toBe(true);
    });

    it('never replays a click that changes or removes something', async () => {
      const click = vi.fn();
      document
        .querySelector('[data-tour="sidebar.boards"]')
        ?.addEventListener('click', click);
      const done = healAnchor(
        'library.search',
        () => [
          { path: ['widget.close'] },
          { path: ['sidebar.boards', 'assign-modal.confirm'] },
        ],
        {},
        new AbortController().signal
      );
      await vi.advanceTimersByTimeAsync(1000);
      await expect(done).resolves.toBe(false);
      expect(click).not.toHaveBeenCalled();
    });
  });

  describe('a row folded into a side menu', () => {
    // Kebab opens the menu; its Share row opens the side menu that holds the target.
    const KEBAB = 'sidebar.boards';
    const SIDE = 'quiz-library.card-share-menu:quiz';
    const TARGET = 'quiz-library.card-share-plc:quiz';
    const routes = () => [{ path: [KEBAB] }, { path: [KEBAB, SIDE] }];
    let kebabClicks = 0;
    const tag = (el: HTMLElement, attrs: object) =>
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    beforeEach(() => {
      kebabClicks = 0;
      vi.useFakeTimers();
      vi.spyOn(
        HTMLElement.prototype,
        'getBoundingClientRect'
      ).mockImplementation(function (this: HTMLElement) {
        const gone = !!this.closest('[hidden]');
        return new DOMRect(10, 10, gone ? 0 : 40, gone ? 0 : 40);
      });
      const kebab = document.createElement('button');
      tag(kebab, tourAttr('sidebar.boards'));
      const menu = document.createElement('div');
      menu.hidden = true;
      const side = document.createElement('button');
      tag(side, tourTypeAttr('quiz-library.card-share-menu', 'quiz'));
      menu.append(side);
      const sub = document.createElement('div');
      sub.hidden = true;
      const target = document.createElement('button');
      tag(target, tourTypeAttr('quiz-library.card-share-plc', 'quiz'));
      sub.append(target);
      kebab.addEventListener('click', () => {
        kebabClicks += 1;
        menu.hidden = !menu.hidden;
        sub.hidden = true;
      });
      side.addEventListener('click', () => {
        sub.hidden = false;
      });
      document.body.append(kebab, menu, sub);
    });
    afterEach(() => {
      document.body.innerHTML = '';
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('opens the menu, then the side menu, without waiting out the first route', async () => {
      const done = healAnchor(TARGET, routes, {}, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(600);
      await expect(done).resolves.toBe(true);
      expect(kebabClicks).toBe(1);
    });

    it('opens only the side menu when the menu is already open', async () => {
      (document.body.children[1] as HTMLElement).hidden = false;
      const done = healAnchor(TARGET, routes, {}, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(600);
      await expect(done).resolves.toBe(true);
      expect(kebabClicks).toBe(0);
    });
  });
});
