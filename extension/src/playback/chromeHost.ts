import type { PlaybackHost } from './controller';
import { readBlurSettings } from '../recorder/blurSettings';
import { framesToCover } from '../recorder/frameCover';
import { pictureFromShot } from '../recorder/fixStep';
import type { Size } from '../recorder/geometry';
import type { WebTourLocator } from '@/types';

type Box = NonNullable<WebTourLocator['box']>;

const isSize = (v: unknown): v is Size =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as Size).w === 'number' &&
  typeof (v as Size).h === 'number' &&
  (v as Size).w > 0 &&
  (v as Size).h > 0;

export const FRAME_REPLY_MS = 1000;
const CAPTURE_MS = 2000;

const sleep = (ms: number) =>
  new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

const ask = (tabId: number, frameId: number, msg: unknown): Promise<unknown> =>
  Promise.race([
    chrome.tabs.sendMessage(tabId, msg, { frameId }).catch(() => null),
    sleep(FRAME_REPLY_MS),
  ]);

const showing = async (tabId: number, windowId: number, url?: string) => {
  const now = await chrome.tabs.get(tabId).catch(() => null);
  return !!now?.active && now.windowId === windowId && now.url === url;
};

interface Shot {
  screenshot: string;
  viewport: Size;
}

async function captureBlurred(tabId: number): Promise<Shot | null> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.active || tab.windowId === undefined) return null;
  const { windowId, url } = tab;
  const blur = await readBlurSettings();
  const frames =
    (await chrome.webNavigation.getAllFrames({ tabId }).catch(() => null)) ??
    [];
  const ids = [0, ...frames.map((f) => f.frameId).filter((id) => id !== 0)];
  try {
    const ready = await Promise.all(
      ids.map((id) => ask(tabId, id, { type: 'wt:shoot', blur }))
    );
    const viewport = ready[0];
    if (!isSize(viewport)) return null;
    const unconfirmed = ids.filter((id, i) => id !== 0 && !isSize(ready[i]));
    if (unconfirmed.length) {
      const cover = framesToCover(frames, unconfirmed);
      if (!cover) return null;
      const covered = await ask(tabId, 0, { type: 'wt:cover', frames: cover });
      if (covered !== true) return null;
    }
    if (!(await showing(tabId, windowId, url))) return null;
    const screenshot = await Promise.race([
      chrome.tabs
        .captureVisibleTab(windowId, { format: 'png' })
        .catch(() => null),
      sleep(CAPTURE_MS),
    ]);
    if (!screenshot || !(await showing(tabId, windowId, url))) return null;
    return { screenshot, viewport };
  } finally {
    await Promise.all(ids.map((id) => ask(tabId, id, { type: 'wt:shot' })));
  }
}

let shooting: Promise<unknown> = Promise.resolve();

const captureInTurn = (tabId: number): Promise<Shot | null> => {
  const run = shooting.then(() => captureBlurred(tabId));
  shooting = run.catch(() => undefined);
  return run;
};

async function shootFix(tabId: number, box: Box) {
  const shot = await captureInTurn(tabId);
  if (!shot) return null;
  const { screenshot, viewport } = shot;
  const target = {
    x: box.x * viewport.w,
    y: box.y * viewport.h,
    width: box.w * viewport.w,
    height: box.h * viewport.h,
  };
  return (await pictureFromShot(screenshot, target, viewport)) ?? null;
}

export const PLAYBACK_ALARM = 'web-tour-sweep';

export function chromeHost(
  post: PlaybackHost['post'],
  readsFixPictures?: PlaybackHost['readsFixPictures']
): PlaybackHost {
  return {
    openTab: async (url) => {
      const tab = await chrome.tabs.create({ url, active: true });
      if (tab.id === undefined) throw new Error('tab has no id');
      return tab.id;
    },
    focusTab: async (tabId) => {
      try {
        const tab = await chrome.tabs.update(tabId, { active: true });
        if (tab?.windowId !== undefined)
          await chrome.windows.update(tab.windowId, { focused: true });
        return true;
      } catch {
        return false;
      }
    },
    tabUrl: async (tabId) => {
      try {
        return (await chrome.tabs.get(tabId)).url ?? null;
      } catch {
        return null;
      }
    },
    navigate: async (tabId, url) => {
      await chrome.tabs.update(tabId, { url });
    },
    closeTab: (tabId) => chrome.tabs.remove(tabId),
    frames: async (tabId) =>
      ((await chrome.webNavigation.getAllFrames({ tabId })) ?? []).map((f) => ({
        frameId: f.frameId,
        parentFrameId: f.parentFrameId,
        url: f.url,
      })),
    inject: async (tabId, frameIds, overlay) => {
      const files = overlay ? ['locator.js', 'overlay.js'] : ['locator.js'];
      try {
        await chrome.scripting.executeScript({
          target: { tabId, frameIds },
          files,
        });
      } catch {
        // A frame on a page Chrome won't script (the Web Store, chrome://) just never reports.
      }
    },
    sendToFrame: (tabId, frameId, msg) => {
      chrome.tabs.sendMessage(tabId, msg, { frameId }).catch(() => {
        // The frame navigated away or has no listener yet; the next commit re-sends.
      });
    },
    load: async <T>(key: string) =>
      (await chrome.storage.session.get(key))[key] as T | undefined,
    save: (entries) => chrome.storage.session.set(entries),
    remove: (keys) => chrome.storage.session.remove(keys),
    post,
    shootFix,
    ...(readsFixPictures ? { readsFixPictures } : {}),
    setTimer: (ms, cb) => {
      setTimeout(cb, ms);
    },
    backstop: () => {
      void chrome.alarms.create(PLAYBACK_ALARM, { delayInMinutes: 0.5 });
    },
    now: () => Date.now(),
  };
}
