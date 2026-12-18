import type { RefCallback } from 'react';

export const CONNECTION_TAB_W = 'var(--connection-tab-w, 0px)';

export const clearConnectionTab = (base: string | number = '0px'): string =>
  `calc(${typeof base === 'number' ? `${base}px` : base} + ${CONNECTION_TAB_W})`;

export const publishConnectionTabSize: RefCallback<HTMLElement> = (el) => {
  const host = el?.parentElement;
  if (!el || !host) return;
  const write = () => {
    host.style.setProperty('--connection-tab-w', `${el.offsetWidth}px`);
    host.style.setProperty('--connection-tab-h', `${el.offsetHeight}px`);
  };
  write();
  const observer =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(write);
  observer?.observe(el);
  return () => {
    observer?.disconnect();
    host.style.removeProperty('--connection-tab-w');
    host.style.removeProperty('--connection-tab-h');
  };
};
