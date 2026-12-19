import { useLayoutEffect, useState } from 'react';

export const usePopoverPosition = (
  open: boolean,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
  width: number
): { top: number; left: number } | null => {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const viewportW =
        typeof window !== 'undefined' ? window.innerWidth : rect.right;
      const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
      setPos({ top: rect.bottom + 4, left });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, triggerRef, width]);
  return pos;
};
