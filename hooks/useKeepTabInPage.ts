import { useEffect } from 'react';
import {
  SEVERAL_STOPS_INSIDE,
  hasOpenDialog,
  nextTabStop,
  tabbables,
} from '@/components/common/useDialogFocus';
import { isElementNode } from '@/utils/domHelpers';

function keepTabInPage(): () => void {
  let pressed: Element | null = null;
  const onPointerDown = (e: Event) => {
    pressed = isElementNode(e.target) ? e.target : null;
  };
  const onFocusIn = () => {
    pressed = null;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || e.defaultPrevented || e.isComposing) return;
    if (e.altKey || e.ctrlKey || e.metaKey || hasOpenDialog()) return;
    const active = document.activeElement;
    const onPage = active === null || active === document.body;
    if (!onPage && active.matches(SEVERAL_STOPS_INSIDE)) return;
    const from = onPage ? (pressed?.isConnected ? pressed : null) : active;
    if (!from && !e.shiftKey) return;
    if (from && nextTabStop(document.body, from, e.shiftKey)) return;
    const stops = tabbables(document.body);
    const next = e.shiftKey ? stops[stops.length - 1] : stops[0];
    if (!next || next.tagName === 'IFRAME') return;
    e.preventDefault();
    next.focus();
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('keydown', onKeyDown);
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('keydown', onKeyDown);
  };
}

export function useKeepTabInPage(enabled: boolean): void {
  useEffect(() => (enabled ? keepTabInPage() : undefined), [enabled]);
}
