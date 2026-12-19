interface CaretPosition {
  node: Node;
  offset: number;
}

interface CaretPositionAPI {
  caretPositionFromPoint?: (
    x: number,
    y: number
  ) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
}

const caretPositionFromPoint = (x: number, y: number): CaretPosition | null => {
  const api = document as Document & CaretPositionAPI;
  if (typeof api.caretPositionFromPoint === 'function') {
    const pos = api.caretPositionFromPoint(x, y);
    if (pos) return { node: pos.offsetNode, offset: pos.offset };
  }
  if (typeof api.caretRangeFromPoint === 'function') {
    const range = api.caretRangeFromPoint(x, y);
    if (range) return { node: range.startContainer, offset: range.startOffset };
  }
  return null;
};

const needsPreventDefaultWorkaround = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (!/Chrome\//.test(ua)) return false;
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  ) {
    return false;
  }
  return true;
};

export const installDragSelectEnhancer = (
  editor: HTMLElement
): (() => void) => {
  const usePreventDefault = needsPreventDefaultWorkaround();
  let anchor: CaretPosition | null = null;
  let isDragging = false;

  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    if (e.detail >= 2) return;
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;

    const target = e.target;
    if (!(target instanceof Node)) return;
    if (!editor.contains(target)) return;

    if (target instanceof Element) {
      if (target.closest('a, input, textarea, select, button, label')) return;
    }

    const pos = caretPositionFromPoint(e.clientX, e.clientY);
    if (!pos) return;
    if (!editor.contains(pos.node)) return;

    if (usePreventDefault) {
      e.preventDefault();

      if (document.activeElement !== editor) {
        editor.focus({ preventScroll: true });
      }

      const sel = window.getSelection();
      if (!sel) return;
      try {
        const range = document.createRange();
        range.setStart(pos.node, pos.offset);
        range.setEnd(pos.node, pos.offset);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch {
        return;
      }
    }

    anchor = pos;
    isDragging = true;
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!isDragging || !anchor) return;
    if (e.buttons === 0) {
      isDragging = false;
      anchor = null;
      return;
    }
    const pos = caretPositionFromPoint(e.clientX, e.clientY);
    if (!pos) return;
    if (!editor.contains(pos.node)) return;

    const sel = window.getSelection();
    if (!sel) return;
    try {
      sel.setBaseAndExtent(anchor.node, anchor.offset, pos.node, pos.offset);
    } catch {
      // `setBaseAndExtent` throws if either offset is out of range
      // for its node (rare race after a concurrent DOM mutation).
      // The next mousemove will retry from a fresh caret position.
    }
  };

  const onMouseUp = () => {
    isDragging = false;
    anchor = null;
  };

  editor.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);

  return () => {
    editor.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  };
};
