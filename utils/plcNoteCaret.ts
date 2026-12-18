import * as Y from 'yjs';

export interface CapturedCaret {
  start: Y.RelativePosition;
  end: Y.RelativePosition;
}

export function captureCaret(
  text: Y.Text,
  el: HTMLTextAreaElement | HTMLInputElement | null
): CapturedCaret | null {
  if (!el || el.ownerDocument.activeElement !== el) return null;
  const length = text.length;
  const start = Math.min(Math.max(el.selectionStart ?? 0, 0), length);
  const end = Math.min(Math.max(el.selectionEnd ?? 0, 0), length);
  return {
    start: Y.createRelativePositionFromTypeIndex(text, start),
    end: Y.createRelativePositionFromTypeIndex(text, end),
  };
}

export function restoreCaret(
  text: Y.Text,
  el: HTMLTextAreaElement | HTMLInputElement | null,
  captured: CapturedCaret | null
): void {
  if (!captured || !el) return;
  const doc = text.doc;
  if (!doc) return;
  const start = Y.createAbsolutePositionFromRelativePosition(
    captured.start,
    doc
  );
  const end = Y.createAbsolutePositionFromRelativePosition(captured.end, doc);
  if (!start || !end) return;
  el.setSelectionRange(start.index, end.index);
}
