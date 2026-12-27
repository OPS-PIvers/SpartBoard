import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chromeHost, FRAME_REPLY_MS } from './chromeHost';

vi.mock('../recorder/fixStep', () => ({
  pictureFromShot: vi.fn(() =>
    Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAAA', w: 4, h: 2 })
  ),
}));

type Sent = { frameId: number; type: string };

const stubChrome = (silent: number[]) => {
  const sent: Sent[] = [];
  const tab = { id: 7, active: true, windowId: 1, url: 'https://a.example/' };
  vi.stubGlobal('chrome', {
    tabs: {
      get: vi.fn(() => Promise.resolve(tab)),
      captureVisibleTab: vi.fn(() => Promise.resolve('data:image/png;base64,')),
      sendMessage: vi.fn(
        (_tabId: number, msg: { type: string }, opts: { frameId: number }) => {
          sent.push({ frameId: opts.frameId, type: msg.type });
          if (silent.includes(opts.frameId) && msg.type === 'wt:shoot')
            return new Promise(() => undefined);
          if (msg.type === 'wt:shoot')
            return Promise.resolve({ w: 800, h: 600 });
          return Promise.resolve(true);
        }
      ),
    },
    webNavigation: {
      getAllFrames: vi.fn(() =>
        Promise.resolve([
          { frameId: 0, parentFrameId: -1, url: 'https://a.example/' },
          { frameId: 5, parentFrameId: 0, url: 'https://ads.example/x' },
        ])
      ),
    },
    storage: { local: { get: vi.fn(() => Promise.resolve({})) } },
  });
  return sent;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('chromeHost shootFix (C15)', () => {
  it('covers a frame that never answers, takes the picture and always lifts the blur', async () => {
    const sent = stubChrome([5]);
    const host = chromeHost(() => undefined);
    const shot = host.shootFix?.(7, { x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
    await vi.advanceTimersByTimeAsync(FRAME_REPLY_MS + 10);
    await expect(shot).resolves.toMatchObject({ w: 4, h: 2 });
    expect(sent).toContainEqual({ frameId: 0, type: 'wt:cover' });
    expect(sent.filter((s) => s.type === 'wt:shot')).toEqual([
      { frameId: 0, type: 'wt:shot' },
      { frameId: 5, type: 'wt:shot' },
    ]);
  });

  it('gives up without a picture when the top frame never answers, and still lifts the blur', async () => {
    const sent = stubChrome([0]);
    const host = chromeHost(() => undefined);
    const shot = host.shootFix?.(7, { x: 0, y: 0, w: 1, h: 1 });
    await vi.advanceTimersByTimeAsync(FRAME_REPLY_MS + 10);
    await expect(shot).resolves.toBeNull();
    expect(sent.filter((s) => s.type === 'wt:shot')).toHaveLength(2);
  });

  it('waits for a slow picture to lift its blur before the next one blurs, so each capture has its blur in place', async () => {
    const log: string[] = [];
    let releaseFirst: (() => void) | null = null;
    let captures = 0;
    const tab = { id: 7, active: true, windowId: 1, url: 'https://a.example/' };
    vi.stubGlobal('chrome', {
      tabs: {
        get: vi.fn(() => Promise.resolve(tab)),
        captureVisibleTab: vi.fn(() => {
          captures++;
          log.push(`capture${captures}`);
          if (captures === 1)
            return new Promise((resolve) => {
              releaseFirst = () => resolve('data:image/png;base64,');
            });
          return Promise.resolve('data:image/png;base64,');
        }),
        sendMessage: vi.fn((_tabId: number, msg: { type: string }) => {
          log.push(msg.type);
          if (msg.type === 'wt:shoot')
            return Promise.resolve({ w: 800, h: 600 });
          return Promise.resolve(true);
        }),
      },
      webNavigation: {
        getAllFrames: vi.fn(() =>
          Promise.resolve([
            { frameId: 0, parentFrameId: -1, url: 'https://a.example/' },
          ])
        ),
      },
      storage: { local: { get: vi.fn(() => Promise.resolve({})) } },
    });
    const host = chromeHost(() => undefined);
    const box = { x: 0, y: 0, w: 1, h: 1 };
    const first = host.shootFix?.(7, box);
    await vi.advanceTimersByTimeAsync(10);
    const second = host.shootFix?.(7, box);
    await vi.advanceTimersByTimeAsync(10);
    expect(log).toEqual(['wt:shoot', 'capture1']);
    releaseFirst!();
    await vi.advanceTimersByTimeAsync(10);
    await Promise.all([first, second]);
    expect(log).toEqual([
      'wt:shoot',
      'capture1',
      'wt:shot',
      'wt:shoot',
      'capture2',
      'wt:shot',
    ]);
  });
});
