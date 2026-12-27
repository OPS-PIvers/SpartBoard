import { installFrameSeeker, isFrameCommand } from './frameScript';
import { createFrameShot, isShotMessage } from './shot';

const LOADED = Symbol.for('spartboard.locator.loaded');
const scope = globalThis as typeof globalThis & { [LOADED]?: true };

const fromServiceWorker = (sender: chrome.runtime.MessageSender) =>
  sender.id === chrome.runtime.id &&
  sender.tab === undefined &&
  sender.url === chrome.runtime.getURL('service-worker.js');

if (!scope[LOADED]) {
  scope[LOADED] = true;
  const run = installFrameSeeker(document, (report) => {
    chrome.runtime.sendMessage(report).catch(() => {
      // The service worker is restarting; the next seek asks again.
    });
  });
  const shot = createFrameShot(document);
  chrome.runtime.onMessage.addListener(
    (message: unknown, sender, reply: (answer: unknown) => void) => {
      if (!fromServiceWorker(sender)) return false;
      if (isShotMessage(message)) {
        void shot(message).then(reply, () => reply(false));
        return true;
      }
      if (isFrameCommand(message)) run(message);
      return false;
    }
  );
}
