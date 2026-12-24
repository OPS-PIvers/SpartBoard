import { useEffect } from 'react';
import {
  SEVERAL_STOPS_INSIDE,
  hasOpenDialog,
  tabbables,
} from '@/components/common/useDialogFocus';

function wrapTab(e: KeyboardEvent): void {
  if (e.key !== 'Tab' || e.defaultPrevented || e.isComposing) return;
  if (e.altKey || e.ctrlKey || e.metaKey || hasOpenDialog()) return;
  const active = document.activeElement;
  const onPage = active === null || active === document.body;
  if (onPage && !e.shiftKey) return;
  if (active?.matches(SEVERAL_STOPS_INSIDE)) return;
  const stops = tabbables(document.body);
  const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
  if (!onPage && active !== edge) return;
  const next = e.shiftKey ? stops[stops.length - 1] : stops[0];
  if (!next || next.tagName === 'IFRAME') return;
  e.preventDefault();
  next.focus();
}

export function useKeepTabInPage(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return undefined;
    document.addEventListener('keydown', wrapTab);
    return () => document.removeEventListener('keydown', wrapTab);
  }, [enabled]);
}
