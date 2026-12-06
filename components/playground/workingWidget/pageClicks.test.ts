import { afterEach, describe, expect, it, vi } from 'vitest';
import { clickAt, unblockAudio } from './pageClicks';
import {
  parseWorkingWidgetUrl,
  readClickAtMessage,
  readClickAtResult,
  workingWidgetUrl,
} from './frameParams';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

// jsdom has no layout, so the point resolves to the element each test names.
const at = (el: Element | null) => {
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => el,
  });
};

describe('clickAt', () => {
  it('clicks the control under the point, as a mouse would', () => {
    document.body.innerHTML = `<button><span id="label">Start</span></button>`;
    const button = document.querySelector('button') as HTMLButtonElement;
    const seen: string[] = [];
    for (const t of [
      'pointerdown',
      'mousedown',
      'pointerup',
      'mouseup',
      'click',
    ])
      button.addEventListener(t, () => seen.push(t));
    at(document.getElementById('label'));
    expect(clickAt(document, 10, 10)).toBe(true);
    expect(seen).toEqual([
      'pointerdown',
      'mousedown',
      'pointerup',
      'mouseup',
      'click',
    ]);
  });

  it('does nothing on plain text or a disabled button', () => {
    document.body.innerHTML = `<p id="text">Hi</p><button disabled id="off">Go</button>`;
    const off = document.getElementById('off') as HTMLButtonElement;
    const click = vi.fn();
    off.addEventListener('click', click);
    at(document.getElementById('text'));
    expect(clickAt(document, 1, 1)).toBe(false);
    at(off);
    expect(clickAt(document, 1, 1)).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
});

describe('click messages and saved clicks', () => {
  it('reads only well-formed messages', () => {
    expect(
      readClickAtMessage({ type: 'playground-click-at', n: 2, x: 5, y: 6 })
    ).toEqual({ n: 2, x: 5, y: 6 });
    expect(
      readClickAtMessage({ type: 'playground-click-at', n: 2, x: 'a', y: 6 })
    ).toBeNull();
    expect(readClickAtMessage({ type: 'other', n: 1, x: 1, y: 1 })).toBeNull();
    expect(
      readClickAtResult({
        type: 'playground-click-at-result',
        n: 3,
        clicked: true,
      })
    ).toEqual({ n: 3, clicked: true });
    expect(
      readClickAtResult({ type: 'playground-click-at-result' })
    ).toBeNull();
  });

  it('carries a Frame’s saved clicks through the page URL', () => {
    const params = {
      widgetType: 'time-tool' as const,
      fixture: 'typical' as const,
      w: 420,
      h: 400,
      showChrome: true,
      showSettings: false,
      showToolbar: false,
      view: null,
      clicks: [
        { x: 206, y: 337 },
        { x: 40, y: 12 },
      ],
    };
    const url = workingWidgetUrl(params);
    expect(parseWorkingWidgetUrl(url.slice(url.indexOf('?')))).toEqual({
      ok: true,
      params,
    });
    expect(
      parseWorkingWidgetUrl('?type=time-tool&click=-5,3&click=x,1')
    ).toMatchObject({ ok: true, params: { widgetType: 'time-tool' } });
    const bad = parseWorkingWidgetUrl('?type=time-tool&click=-5,3&click=x,1');
    expect(bad.ok && bad.params.clicks).toBeFalsy();
  });
});

describe('unblockAudio', () => {
  it('lets a widget go on when sound is waiting for a real click', async () => {
    vi.useFakeTimers();
    class FakeCtx {
      resume() {
        return new Promise<void>(() => undefined);
      }
    }
    const win = { AudioContext: FakeCtx, setTimeout } as unknown as Window;
    unblockAudio(win);
    let done = false;
    void new FakeCtx().resume().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(150);
    expect(done).toBe(true);
    vi.useRealTimers();
  });
});
