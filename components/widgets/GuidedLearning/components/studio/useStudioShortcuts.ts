import { useEffect, useEffectEvent } from 'react';

export interface StudioShortcut {
  id: string;
  key: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  printable?: boolean;
  whileEditing?: boolean;
  when?: (event: KeyboardEvent) => boolean;
  run: (event: KeyboardEvent) => void;
}

export interface StudioShortcutOptions {
  editing?: boolean;
  enabled?: boolean;
}

const TYPING_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TYPING_SELECTOR) !== null;
}

export function matchesShortcut(
  event: KeyboardEvent,
  row: StudioShortcut
): boolean {
  const mod = event.ctrlKey || event.metaKey;
  if (row.printable) {
    return event.key.length === 1 && event.key !== ' ' && !mod && !event.altKey;
  }
  return (
    event.key.toLowerCase() === row.key.toLowerCase() &&
    mod === Boolean(row.mod) &&
    event.shiftKey === Boolean(row.shift) &&
    event.altKey === Boolean(row.alt)
  );
}

export function modShortcutLabel(key: string, shift = false): string {
  const apple =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);
  const k = key.toUpperCase();
  if (apple) return `${shift ? '⇧' : ''}⌘${k}`;
  return `Ctrl+${shift ? 'Shift+' : ''}${k}`;
}

export function hasTextSelection(): boolean {
  return (window.getSelection?.()?.toString() ?? '') !== '';
}

export function useStudioShortcuts(
  keymap: readonly StudioShortcut[],
  { editing = false, enabled = true }: StudioShortcutOptions = {}
): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const typing = isTypingTarget(event.target);
    const row = keymap.find(
      (r) => matchesShortcut(event, r) && (!r.when || r.when(event))
    );
    if (!row) return;
    if (editing ? !row.whileEditing : typing) return;
    event.preventDefault();
    event.stopPropagation();
    row.run(event);
  });

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [enabled]);
}
