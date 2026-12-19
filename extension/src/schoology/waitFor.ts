export function waitUntil(
  ready: () => boolean,
  root: Node,
  ms: number
): Promise<boolean> {
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(ok);
    };
    const observer = new MutationObserver(() => {
      if (ready()) finish(true);
    });
    const timer = setTimeout(() => finish(false), ms);
    observer.observe(root, { childList: true, subtree: true });
  });
}

export function watchChange(
  read: () => string,
  initial: string,
  root: Node,
  onChange: () => void
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (read() === initial) return;
      onChange();
    }, 300);
  });
  const stop = () => {
    clearTimeout(timer);
    observer.disconnect();
  };
  observer.observe(root, { childList: true, subtree: true });
  return stop;
}
