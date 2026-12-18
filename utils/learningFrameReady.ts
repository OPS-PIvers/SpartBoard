import {
  inLearningFrame,
  PL_FRAME_READY_MESSAGE,
} from '@/config/professionalLearning';

const SETTLE_MS = 300;

let shown = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let sent = false;
let watching = false;
const noop = () => undefined;

const settle = () => {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  if (sent || shown > 0) return;
  timer = setTimeout(() => {
    if (shown > 0 || sent) return;
    sent = true;
    window.parent.postMessage(
      { type: PL_FRAME_READY_MESSAGE },
      window.location.origin
    );
  }, SETTLE_MS);
};

const watch = () => {
  if (watching) return;
  watching = true;
  if (document.readyState === 'complete') settle();
  else window.addEventListener('load', settle, { once: true });
};

export const trackFrameLoader = (): (() => void) => {
  if (!inLearningFrame()) return noop;
  watch();
  shown += 1;
  settle();
  return () => {
    shown -= 1;
    settle();
  };
};

export const watchFrameReady = (): void => {
  if (inLearningFrame()) watch();
};
