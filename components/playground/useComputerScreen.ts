import { useSyncExternalStore } from 'react';

const WIDE_QUERY = '(min-width: 1024px) and (pointer: fine)';
const subscribeWide = (cb: () => void) => {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
const getWide = () => window.matchMedia(WIDE_QUERY).matches;

/** D3: mouse, trackpad and keyboard only. */
export const useComputerScreen = () =>
  useSyncExternalStore(subscribeWide, getWide, () => true);
