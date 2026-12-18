import { useRef, useState, type KeyboardEvent } from 'react';
import { useClickOutside } from '@/hooks/useClickOutside';

export function usePickMenu(onClose?: () => void) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useClickOutside(rootRef, () => {
    if (!open) return;
    onClose?.();
    setOpen(false);
  });
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    onClose?.();
    setOpen(false);
  };
  return { open, setOpen, rootRef, onKeyDown };
}
