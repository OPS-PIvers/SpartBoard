import { useEffect, useRef, type KeyboardEvent } from 'react';

export const QUIET_DND_ACCESSIBILITY = {
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
  screenReaderInstructions: { draggable: '' },
};

export function ignoreHeldEnter(e: KeyboardEvent): void {
  if (e.repeat && e.key === 'Enter') e.preventDefault();
}

export function useKeyboardChipFocus() {
  const rootRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<string | null>(null);
  useEffect(() => {
    const target = pendingRef.current;
    if (!target) return;
    const chip = Array.from(
      rootRef.current?.querySelectorAll<HTMLElement>('[data-chip]') ?? []
    ).find((el) => el.dataset.chip === target);
    if (!chip) return;
    pendingRef.current = null;
    chip.focus();
  });
  const focusChip = (chipId: string) => {
    pendingRef.current = chipId;
  };
  return [rootRef, focusChip] as const;
}
