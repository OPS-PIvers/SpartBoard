import css from './overlay.css?inline';
import { mountOverlay, type OverlayHandle } from './mount';
import { parseOverlayState } from './overlayState';
import { benchMark } from '../bench';
import { OVERLAY_LOADED } from './loaded';

let overlay: OverlayHandle | null = null;

const fromServiceWorker = (sender: chrome.runtime.MessageSender) =>
  sender.id === chrome.runtime.id &&
  sender.tab === undefined &&
  sender.url === chrome.runtime.getURL('service-worker.js');

const scope = globalThis as typeof globalThis & { [OVERLAY_LOADED]?: true };

if (!scope[OVERLAY_LOADED]) {
  scope[OVERLAY_LOADED] = true;
  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
    if (
      !fromServiceWorker(sender) ||
      typeof message !== 'object' ||
      message === null
    ) {
      return false;
    }
    const { type, state } = message as { type?: unknown; state?: unknown };
    if (type === 'overlay/unmount') {
      overlay?.unmount();
      overlay = null;
    } else if (type === 'overlay/render') {
      const parsed = parseOverlayState(state);
      if (!parsed) return false;
      benchMark('render', {
        status: parsed.status,
        current: parsed.current,
        targetHere: parsed.targetHere,
      });
      overlay ??= mountOverlay(css, (action) => {
        chrome.runtime
          .sendMessage({ type: 'overlay/action', action })
          .catch(() => {
            // The service worker is restarting; the learner can press again.
          });
      });
      overlay.render(parsed);
    }
    return false;
  });
}
