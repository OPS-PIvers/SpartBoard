import { useCallback, useRef, useState } from 'react';

export const NEW_ITEM = 'new';

export const useOpenItem = () => {
  const [openId, setOpenId] = useState<string | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const open = useCallback((id: string, from: HTMLElement) => {
    anchorRef.current = from;
    setOpenId(id);
  }, []);
  const close = useCallback(() => setOpenId(null), []);
  return { openId, anchorRef, open, close };
};
