import { useRef } from 'react';
import type { NeedDoPutThenSectionId } from '@/types';
import { tourAttr } from '@/config/tourAnchors';

/** Tile colors offered on the board, from the widget's starting tiles. */
export const TILE_COLORS = [
  { name: 'Blue', hex: '#0ea5e9' },
  { name: 'Green', hex: '#22c55e' },
  { name: 'Orange', hex: '#f59e0b' },
  { name: 'Pink', hex: '#ec4899' },
  { name: 'Purple', hex: '#8b5cf6' },
  { name: 'Red', hex: '#ef4444' },
  { name: 'Yellow', hex: '#facc15' },
  { name: 'Charcoal', hex: '#334155' },
  { name: 'Light gray', hex: '#e2e8f0' },
] as const;

export const addAnchor = (
  id: NeedDoPutThenSectionId,
  widgetId: string,
  widgetType: string
) =>
  ({
    need: tourAttr('need-do-put-then.add-need', widgetId, widgetType),
    do: tourAttr('need-do-put-then.add-do', widgetId, widgetType),
    put: tourAttr('need-do-put-then.add-put', widgetId, widgetType),
    then: tourAttr('need-do-put-then.add-then', widgetId, widgetType),
  })[id];

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `tile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// Focus a row's input once it mounts after an add.
export const useFocusQueue = <
  E extends HTMLElement = HTMLTextAreaElement,
>() => {
  const pending = useRef<string | null>(null);
  const register = (key: string) => (el: E | null) => {
    if (el && pending.current === key) {
      pending.current = null;
      el.focus();
    }
  };
  const focus = (key: string) => {
    pending.current = key;
  };
  return { register, focus };
};
