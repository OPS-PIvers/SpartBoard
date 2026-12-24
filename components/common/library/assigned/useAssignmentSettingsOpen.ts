import { useId, useState } from 'react';

const OPEN_KEY = 'spart.assignedSettingsOpen.v1';
const readOpen = (): boolean => {
  try {
    return localStorage.getItem(OPEN_KEY) !== 'closed';
  } catch {
    return true;
  }
};
const writeOpen = (open: boolean) => {
  try {
    localStorage.setItem(OPEN_KEY, open ? 'open' : 'closed');
  } catch {
    // Remembering the card is a convenience only.
  }
};

export const scrollIntoReach = (el: HTMLElement | null) =>
  el?.scrollIntoView({
    block: 'nearest',
    behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth',
  });

function outOfSight(el: HTMLElement): boolean {
  const card = el.getBoundingClientRect();
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (!/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY))
      continue;
    const box = p.getBoundingClientRect();
    const shown =
      Math.min(card.bottom, box.bottom) - Math.max(card.top, box.top);
    if (shown < Math.min(card.height, box.height) / 2) return true;
  }
  return false;
}

export function useAssignmentSettingsOpen(): {
  cardId: string;
  open: boolean;
  openedHere: boolean;
  toggle: () => void;
} {
  const cardId = useId();
  const [open, setOpen] = useState(readOpen);
  const [openedHere, setOpenedHere] = useState(false);
  return {
    cardId,
    open,
    openedHere,
    toggle: () => {
      const card = open ? document.getElementById(cardId) : null;
      if (card && outOfSight(card)) {
        scrollIntoReach(card);
        return;
      }
      setOpen(!open);
      setOpenedHere(!open);
      writeOpen(!open);
    },
  };
}
