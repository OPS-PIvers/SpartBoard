import type { LinkTarget } from '@/types';
import { applyTargetToAnchor } from './linkTargets';

/** Where a new or edited link goes in a rich-text editor. */
export interface NoteLinkSpot {
  range: Range;
  /** The link the selection is in, when editing one. */
  anchor: HTMLAnchorElement | null;
  /** The words the dialog starts with. */
  text: string;
}

const closestAnchor = (
  node: Node | null,
  editor: HTMLElement
): HTMLAnchorElement | null => {
  const el = node instanceof Element ? node : (node?.parentElement ?? null);
  const anchor = el?.closest('a');
  return anchor && editor.contains(anchor) ? anchor : null;
};

/** The editor's current selection as a link spot; null when the selection is outside the editor. */
export function readNoteLinkSpot(editor: HTMLElement): NoteLinkSpot | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return null;
  const anchor =
    closestAnchor(range.startContainer, editor) ??
    closestAnchor(range.endContainer, editor);
  return {
    range: range.cloneRange(),
    anchor,
    text: anchor ? (anchor.textContent ?? '') : range.toString().trim(),
  };
}

/** Puts a link at the spot: edits the link it is in, links the selected words, or inserts the words at the cursor. */
export function writeNoteLink(
  editor: HTMLElement,
  spot: NoteLinkSpot,
  text: string,
  target: LinkTarget
): void {
  if (spot.anchor && editor.contains(spot.anchor)) {
    if ((spot.anchor.textContent ?? '') !== text)
      spot.anchor.textContent = text;
    applyTargetToAnchor(spot.anchor, target);
    return;
  }
  const selection = window.getSelection();
  editor.focus();
  selection?.removeAllRanges();
  selection?.addRange(spot.range);
  const marker = `#spartboard-new-${Math.random().toString(36).slice(2)}`;
  if (!spot.range.collapsed && spot.range.toString().trim() === text) {
    // Linking the selected words keeps their bold, colour and size.
    document.execCommand('createLink', false, marker);
  } else {
    const a = document.createElement('a');
    a.setAttribute('href', marker);
    a.textContent = text;
    document.execCommand('insertHTML', false, a.outerHTML);
  }
  for (const made of editor.querySelectorAll<HTMLAnchorElement>(
    `a[href="${marker}"]`
  )) {
    applyTargetToAnchor(made, target);
  }
}

/** Removes a link and keeps its words. */
export function unwrapNoteLink(anchor: HTMLAnchorElement): void {
  const parent = anchor.parentNode;
  if (!parent) return;
  while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor);
  parent.removeChild(anchor);
}
