import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  mountOverlay,
  OVERLAY_HOST_SELECTOR,
  type OverlayHandle,
} from './mount';
import { aheadState, LOOKING_DELAY_MS, placeTip } from './OverlayRoot';
import type {} from '../playback/frameScript';

const state = {
  title: 'Open Grades',
  text: '<img src=x onerror=alert(1)>Click Grades.',
  current: 2,
  total: 3,
  status: 'shown' as const,
  role: 'top' as const,
  targetHere: true,
  observe: false,
  picture: null,
};

const target = document.createElement('button');
target.getBoundingClientRect = () => new DOMRect(40, 40, 120, 32);
target.scrollIntoView = () => undefined;
globalThis.__sbWebTourFrame = { target: { token: 't', el: target } };

const STYLED = '.hidden{display:none}';

let handle: OverlayHandle | null = null;
let shadow: ShadowRoot | null = null;

const captureShadow = () => {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- re-called with the element as `this`
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (
    this: Element,
    init: ShadowRootInit
  ) {
    shadow = attach.call(this, init);
    return shadow;
  });
};

afterEach(() => {
  act(() => handle?.unmount());
  handle = null;
  shadow = null;
  vi.restoreAllMocks();
});

describe('mountOverlay', () => {
  it('draws the tour inside a closed shadow root, with tip text as plain text', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() => handle?.render(state));

    const host = document.querySelector(OVERLAY_HOST_SELECTOR);
    expect(host).not.toBeNull();
    expect(host?.shadowRoot).toBeNull();
    expect(host?.hasAttribute('data-tour-ignore')).toBe(true);
    expect(host?.getAttribute('style')).toContain(
      'z-index: 2147483647 !important'
    );
    expect(document.querySelector('[data-testid="tour-callout"]')).toBeNull();

    const tip = shadow?.querySelector('[data-testid="tour-callout"]');
    expect(tip?.textContent).toContain('Open Grades');
    expect(tip?.textContent).toContain(
      '<img src=x onerror=alert(1)>Click Grades.'
    );
    expect(shadow?.querySelector('img')).toBeNull();
    expect(
      shadow?.querySelector('[data-testid="tour-spotlight"]')
    ).not.toBeNull();
    expect(shadow?.querySelector('[data-testid="tour-bar"]')).not.toBeNull();
  });

  it('keeps the line breaks the author typed in the tip text', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    act(() =>
      handle?.render({ ...state, text: 'Click Grades.\n\nThen pick a class.' })
    );
    const body = [...(shadow?.querySelectorAll('p') ?? [])].find((p) =>
      p.textContent?.includes('Then pick a class.')
    );
    expect(body?.classList.contains('whitespace-pre-line')).toBe(true);
    expect(body?.textContent).toBe('Click Grades.\n\nThen pick a class.');
  });

  it('has no Autopilot and keeps nothing in the site storage', () => {
    captureShadow();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    handle = mountOverlay(STYLED, vi.fn());
    act(() => handle?.render(state));
    expect(shadow?.querySelector('[role="switch"]')).toBeNull();
    const grip = shadow?.querySelector('[data-testid="tour-bar-grip"]');
    act(() => {
      grip?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
      );
    });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('reports bar actions and removes its host on unmount', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() => handle?.render(state));
    const buttons = [
      ...(shadow?.querySelectorAll('[data-testid="tour-bar"] button') ?? []),
    ];
    const byText = (text: string) =>
      buttons.find((b) => b.textContent?.trim() === text);
    act(() => (byText('Back') as HTMLButtonElement | undefined)?.click());
    act(() => (byText('Next') as HTMLButtonElement | undefined)?.click());
    expect(onAction.mock.calls).toEqual([['back'], ['next']]);
    act(() => handle?.unmount());
    handle = null;
    expect(document.querySelector(OVERLAY_HOST_SELECTOR)).toBeNull();
  });

  it('announces each step, and nothing while the next one is sought', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    const said = () =>
      shadow?.querySelector('[data-testid="tour-announcer"]')?.textContent;
    act(() =>
      handle?.render({
        ...state,
        current: 1,
        text: 'Click **Grades**.',
      })
    );
    expect(said()).toBe('Step 1 of 3. Open Grades. Click Grades.');
    act(() =>
      handle?.render({ ...state, title: 'Pick a class', text: 'Pick one.' })
    );
    expect(said()).toBe('Step 2 of 3. Pick a class. Pick one.');
    act(() =>
      handle?.render({ ...state, status: 'seeking', targetHere: false })
    );
    expect(said()).toBe('');
  });

  it('leaves the tour on Escape only when focus is in the overlay', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() => handle?.render(state));
    const escape = () =>
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    act(() => {
      document.body.dispatchEvent(escape());
    });
    expect(onAction).not.toHaveBeenCalled();
    act(() => {
      shadow
        ?.querySelector('[data-testid="tour-bar"] button')
        ?.dispatchEvent(escape());
    });
    expect(onAction.mock.calls).toEqual([['exit']]);
  });
});

describe('web tour states', () => {
  const picture = { mime: 'image/png' as const, data: 'AAAA', w: 10, h: 10 };

  it('shows the next step as soon as this frame finds it, before the worker renders it', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    const ahead = {
      token: 'next',
      title: 'Pick a class',
      text: 'Pick one.',
      observe: false,
    };
    act(() => handle?.render({ ...state, ahead }));
    const title = () =>
      shadow?.querySelector('[data-testid="tour-step-title"]')?.textContent;
    expect(title()).toBe('Open Grades');
    expect(aheadState({ ...state, ahead }, 'next')).toMatchObject({
      title: 'Pick a class',
      text: 'Pick one.',
      current: 3,
    });
    expect(aheadState({ ...state, ahead }, 't')).not.toHaveProperty('ahead');
    expect(aheadState({ ...state, ahead }, 't').title).toBe('Open Grades');
  });

  it('says it is looking only when the next step takes a while to find', () => {
    vi.useFakeTimers();
    try {
      captureShadow();
      handle = mountOverlay(STYLED, vi.fn());
      act(() =>
        handle?.render({ ...state, status: 'seeking', targetHere: false })
      );
      const tip = () => shadow?.querySelector('[data-testid="tour-callout"]');
      expect(tip()?.querySelector('[role="status"]')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(LOOKING_DELAY_MS);
      });
      expect(tip()?.querySelector('[role="status"]')).not.toBeNull();
      act(() => handle?.render(state));
      expect(tip()?.querySelector('[role="status"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('folds the tip into a waiting chip with the picture behind Show me where, when the target can not be found (P4)', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() =>
      handle?.render({
        ...state,
        status: 'fallback',
        targetHere: false,
        picture,
        skipped: [],
      })
    );
    const q = (id: string) => shadow?.querySelector(`[data-testid="${id}"]`);
    expect(q('tour-waiting-chip')?.textContent).toContain('Step 2 is waiting');
    expect(q('web-tour-find-it')).toBeNull();
    expect(q('tour-callout')).toBeNull();
    expect(q('tour-spotlight')).toBeNull();
    expect(q('tour-take-me-back')).toBeNull();
    expect(q('web-tour-picture')).toBeNull();
    act(() => (q('tour-show-me-where') as HTMLButtonElement).click());
    expect(q('web-tour-picture')?.getAttribute('src')).toBe(
      'data:image/png;base64,AAAA'
    );
    const bar = q('tour-bar') as HTMLElement;
    act(() =>
      [...bar.querySelectorAll('button')]
        .find((b) => b.textContent === 'Next')
        ?.click()
    );
    expect(onAction).toHaveBeenCalledWith('next');
  });

  it('offers Take me back on the chip and on another page only when the worker says it can (P5)', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    const q = (id: string) => shadow?.querySelector(`[data-testid="${id}"]`);
    act(() =>
      handle?.render({
        ...state,
        status: 'fallback',
        targetHere: false,
        takeBack: true,
      })
    );
    act(() => (q('tour-take-me-back') as HTMLButtonElement).click());
    expect(onAction).toHaveBeenCalledWith('takeBack');
    act(() =>
      handle?.render({
        ...state,
        status: 'wrong-page',
        targetHere: false,
        takeBack: true,
      })
    );
    expect(q('web-tour-other-page')).not.toBeNull();
    expect(q('tour-take-me-back')).not.toBeNull();
    act(() =>
      handle?.render({ ...state, status: 'wrong-page', targetHere: false })
    );
    expect(q('tour-take-me-back')).toBeNull();
  });

  it('draws the step picture markup over the picture in Show me where (E5)', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    act(() =>
      handle?.render({
        ...state,
        status: 'fallback',
        targetHere: false,
        picture,
        markup: [{ id: 'm1', kind: 'number', x: 0.5, y: 0.5, n: 1 }],
      })
    );
    const q = (id: string) => shadow?.querySelector(`[data-testid="${id}"]`);
    act(() => (q('tour-show-me-where') as HTMLButtonElement).click());
    expect(q('web-tour-picture')).not.toBeNull();
    expect(q('tour-picture-markup')).not.toBeNull();
  });

  it('rings the control in Show me where when the picture knows where it is, and shows the picture alone otherwise', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    const q = (id: string) => shadow?.querySelector(`[data-testid="${id}"]`);
    act(() =>
      handle?.render({
        ...state,
        status: 'fallback',
        targetHere: false,
        picture,
        target: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 },
      })
    );
    act(() => (q('tour-show-me-where') as HTMLButtonElement).click());
    expect((q('step-picture-ring') as HTMLElement | null)?.style.left).toBe(
      '10%'
    );
    act(() =>
      handle?.render({
        ...state,
        status: 'fallback',
        targetHere: false,
        picture,
      })
    );
    expect(q('web-tour-picture')).not.toBeNull();
    expect(q('step-picture-ring')).toBeNull();
  });

  it('draws skipped steps hollow on the step bar (P3)', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    act(() => handle?.render({ ...state, current: 3, total: 4, skipped: [0] }));
    const dots = [
      ...(shadow?.querySelector('[data-testid="tour-bar-dots"]')?.children ??
        []),
    ];
    expect(dots.map((d) => d.hasAttribute('data-skipped'))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('shows the check result and a Next button on a found click step in check mode', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() => handle?.render(state));
    expect(shadow?.querySelector('[data-testid="tour-tip-next"]')).toBeNull();
    act(() => handle?.render({ ...state, check: 'ambiguous' }));
    expect(
      shadow?.querySelector('[data-testid="web-tour-check-result"]')
        ?.textContent
    ).toBe('Matches more than one');
    const next = shadow?.querySelector(
      '[data-testid="tour-tip-next"]'
    ) as HTMLButtonElement | null;
    expect(next?.textContent).toMatch(/Next/);
    act(() => next?.click());
    expect(onAction).toHaveBeenCalledWith('next');
    act(() => handle?.render({ ...state, check: 'pending' }));
    expect(
      shadow?.querySelector('[data-testid="web-tour-check-result"]')
    ).toBeNull();
  });

  it('tells the author to type or choose on a step the check could not do', () => {
    captureShadow();
    handle = mountOverlay(STYLED, () => undefined);
    for (const checkWait of ['value', 'stuck'] as const) {
      act(() => handle?.render({ ...state, check: 'found', checkWait }));
      expect(
        shadow?.querySelector('[data-testid="web-tour-check-wait"]')
          ?.textContent
      ).toContain('Type or choose it yourself');
    }
  });

  it('says the step is on another page', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    act(() =>
      handle?.render({
        ...state,
        status: 'wrong-page',
        targetHere: false,
        picture,
      })
    );
    expect(
      shadow?.querySelector('[data-testid="web-tour-other-page"]')
    ).not.toBeNull();
    expect(
      shadow?.querySelector('[data-testid="web-tour-picture"]')
    ).not.toBeNull();
  });

  it('draws a Message step as a tip with Next and no spotlight or picture (X7)', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() =>
      handle?.render({
        ...state,
        title: 'Welcome',
        text: 'We start in Gemini.',
        targetHere: false,
        observe: true,
        message: true,
      })
    );
    const tip = shadow?.querySelector('[data-testid="tour-callout"]');
    expect(tip?.textContent).toContain('Welcome');
    expect(tip?.textContent).toContain('We start in Gemini.');
    expect(shadow?.querySelector('[data-testid="tour-spotlight"]')).toBeNull();
    expect(
      shadow?.querySelector('[data-testid="web-tour-picture"]')
    ).toBeNull();
    const next = shadow?.querySelector<HTMLButtonElement>(
      '[data-testid="tour-tip-next"]'
    );
    expect(next?.textContent).toBe('Next');
    act(() => next?.click());
    expect(onAction).toHaveBeenCalledWith('next');
  });

  it('offers Go to the next site on a switch tip and on a message before a switch (X2, X6)', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() =>
      handle?.render({
        ...state,
        title: '',
        text: '',
        status: 'switch',
        targetHere: false,
        go: 'claude.ai',
      })
    );
    const tip = shadow?.querySelector('[data-testid="tour-callout"]');
    expect(tip?.textContent).toContain('Next we continue on claude.ai');
    expect(
      shadow?.querySelector('[data-testid="web-tour-other-page"]')
    ).toBeNull();
    const go = shadow?.querySelector<HTMLButtonElement>(
      '[data-testid="tour-tip-next"]'
    );
    expect(go?.textContent).toBe('Go to claude.ai');
    act(() => go?.click());
    expect(onAction).toHaveBeenLastCalledWith('go');
    act(() =>
      handle?.render({
        ...state,
        title: 'Now Claude',
        targetHere: false,
        observe: true,
        message: true,
        go: 'claude.ai',
      })
    );
    expect(
      shadow?.querySelector('[data-testid="tour-tip-next"]')?.textContent
    ).toBe('Go to claude.ai');
  });

  it('draws only the spotlight in a frame that holds the target', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    act(() => handle?.render({ ...state, role: 'target' }));
    expect(
      shadow?.querySelector('[data-testid="tour-spotlight"]')
    ).not.toBeNull();
    expect(shadow?.querySelector('[data-testid="tour-bar"]')).toBeNull();
    expect(shadow?.querySelector('[data-testid="tour-callout"]')).toBeNull();
  });

  it('ends the tour from the finished tip', () => {
    captureShadow();
    const onAction = vi.fn();
    handle = mountOverlay(STYLED, onAction);
    act(() =>
      handle?.render({
        ...state,
        current: 3,
        status: 'done',
        targetHere: false,
      })
    );
    expect(
      shadow?.querySelector('[data-testid="tour-callout"]')?.textContent
    ).toContain('Tour complete');
    act(() =>
      (
        shadow?.querySelector(
          '[data-testid="tour-tip-next"]'
        ) as HTMLButtonElement | null
      )?.click()
    );
    expect(onAction).toHaveBeenCalledWith('exit');
  });
});

describe('placeTip', () => {
  const view = { w: 1280, h: 800 };

  it('centres the tip when there is no target', () => {
    expect(placeTip(null, view)).toEqual({
      left: 480,
      top: 800 / 3,
      width: 320,
    });
  });

  it('keeps the tip on screen next to a target at the edge', () => {
    const tip = placeTip({ x: 1250, y: 760, width: 30, height: 30 }, view);
    expect(tip.left + tip.width).toBeLessThanOrEqual(view.w - 12);
    expect(tip.top).toBeUndefined();
  });

  it('pins a tip above its target by the bottom edge, clear of the target', () => {
    const tip = placeTip({ x: 20, y: 700, width: 200, height: 40 }, view);
    expect(tip).toEqual({ left: 12, bottom: 800 - 700 + 24, width: 320 });
  });

  it('moves a tall tip above a mid-screen target instead of past the bottom', () => {
    const rect = { x: 20, y: 400, width: 200, height: 40 };
    expect(placeTip(rect, view, 120).top).toBe(464);
    expect(placeTip(rect, view, 340)).toEqual({
      left: 12,
      bottom: 800 - 400 + 24,
      width: 320,
    });
  });

  it('caps a tip on the roomier side when neither side has room', () => {
    const tip = placeTip({ x: 20, y: 150, width: 200, height: 40 }, view, 700);
    expect(tip).toEqual({
      left: 12,
      top: 214,
      width: 320,
      maxH: 800 - 214 - 12,
    });
  });

  it('never covers a mid-screen target on a short screen', () => {
    const rect = { x: 20, y: 320, width: 200, height: 40 };
    const tip = placeTip(rect, { w: 1280, h: 650 }, 300);
    expect(tip).toEqual({
      left: 12,
      bottom: 650 - 320 + 24,
      width: 320,
      maxH: 284,
    });
    expect(650 - (tip.bottom ?? 0)).toBeLessThan(rect.y);
  });

  it('keeps a tall tip on screen when there is no room above the target', () => {
    const rect = { x: 20, y: 200, width: 200, height: 600 };
    expect(placeTip(rect, view, 120).bottom).toBe(800 - 200 + 24);
    expect(placeTip(rect, view, 220)).toEqual({
      left: 12,
      bottom: 800 - 200 + 24,
      width: 320,
      maxH: 164,
    });
  });

  it('covers the target rather than cap a side too small for the tip chrome', () => {
    const rect = { x: 20, y: 320, width: 200, height: 40 };
    expect(placeTip(rect, { w: 1280, h: 650 }, 300, 300)).toEqual({
      left: 12,
      top: 12,
      width: 320,
      maxH: 650 - 24,
    });
  });

  it('falls back to the top when a target leaves no room on either side', () => {
    const rect = { x: 20, y: 40, width: 200, height: 700 };
    expect(placeTip(rect, view, 220)).toEqual({
      left: 12,
      top: 12,
      width: 320,
      maxH: 800 - 24,
    });
  });
});

describe('stylesheet safety', () => {
  it('dims with an inline fill and lets clicks through to the website', () => {
    captureShadow();
    handle = mountOverlay(STYLED, vi.fn());
    act(() => handle?.render(state));
    const dim = shadow?.querySelector('[data-testid="tour-spotlight"] path');
    expect(dim?.getAttribute('fill')).toBe('rgba(2,6,23,0.55)');
    expect((dim as SVGPathElement | null)?.style.pointerEvents).toBe('none');
  });

  it('shows the find-it tip instead of a spotlight when the stylesheet is missing', () => {
    captureShadow();
    handle = mountOverlay('', vi.fn());
    act(() => handle?.render(state));
    expect(shadow?.querySelector('[data-testid="tour-spotlight"]')).toBeNull();
    expect(
      shadow?.querySelector('[data-testid="web-tour-find-it"]')
    ).not.toBeNull();
  });
});
