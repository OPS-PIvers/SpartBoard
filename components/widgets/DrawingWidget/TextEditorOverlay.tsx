import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { TextObject } from '@/types';
import {
  LINE_HEIGHT_RATIO,
  STICKY_PAD,
  fitStickyFontSize,
  measureTextObject,
} from './renderers/text';

export interface TextEditorHandle {
  commit: () => void;
}

interface TextEditorOverlayProps {
  object: TextObject;
  canvasRect: DOMRect;
  canvasSize: { width: number; height: number };
  onCommit: (next: TextObject) => void;
  onCancel: () => void;
  ref?: React.Ref<TextEditorHandle>;
}

export const TextEditorOverlay: React.FC<TextEditorOverlayProps> = ({
  object,
  canvasRect,
  canvasSize,
  onCommit,
  onCancel,
  ref,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const onCommitRef = useRef(onCommit);
  const onCancelRef = useRef(onCancel);
  const objectRef = useRef(object);
  // eslint-disable-next-line react-hooks/refs
  onCommitRef.current = onCommit;
  // eslint-disable-next-line react-hooks/refs
  onCancelRef.current = onCancel;
  // eslint-disable-next-line react-hooks/refs
  objectRef.current = object;
  const finalizedRef = useRef(false);
  const seededRef = useRef<TextObject | null>(null);

  const scaleX = canvasSize.width > 0 ? canvasRect.width / canvasSize.width : 1;
  const scaleY =
    canvasSize.height > 0 ? canvasRect.height / canvasSize.height : 1;
  const leftPx = canvasRect.left + object.x * scaleX;
  const topPx = canvasRect.top + object.y * scaleY;
  const widthPx = object.w * scaleX;
  const heightPx = object.h * scaleY;
  const sticky = object.sticky;
  const fontSizePx =
    (sticky ? fitStickyFontSize(object) : object.fontSize) * scaleY;

  const measure = (node: HTMLDivElement, obj: TextObject) => {
    if (obj.sticky) return { w: obj.w, h: obj.h };
    const w = obj.wrap
      ? obj.w
      : Math.max(Math.ceil(node.offsetWidth / scaleX), obj.fontSize);
    const h = Math.max(
      Math.ceil(node.offsetHeight / scaleY),
      Math.ceil(obj.fontSize * LINE_HEIGHT_RATIO)
    );
    return { w, h };
  };

  const commitContent = (
    obj: TextObject,
    node: HTMLDivElement | null,
    fromContent = false
  ) => {
    const raw = node?.innerText ?? '';
    const sanitized = raw.replace(/\r\n/g, '\n').replace(/\n+$/u, '');
    let size = { w: obj.w, h: obj.h };
    if (obj.sticky) {
      size = { w: obj.w, h: obj.h };
    } else if (fromContent) {
      const natural = measureTextObject({ ...obj, content: sanitized });
      size = { w: obj.wrap ? obj.w : natural.w, h: natural.h };
    } else if (node) {
      size = measure(node, obj);
    }
    onCommitRef.current({ ...obj, ...size, content: sanitized });
  };
  const commitContentRef = useRef(commitContent);
  // eslint-disable-next-line react-hooks/refs
  commitContentRef.current = commitContent;

  useEffect(() => {
    const node = editorRef.current;
    if (!node) return;
    const prev = seededRef.current;
    if (prev && prev.id !== objectRef.current.id && !finalizedRef.current) {
      commitContentRef.current(prev, node, true);
    }
    seededRef.current = objectRef.current;
    node.innerText = objectRef.current.content;
    finalizedRef.current = false;
    node.focus();
    const sel = window.getSelection();
    if (sel) {
      sel.selectAllChildren(node);
      sel.collapseToEnd();
    }
  }, [object.id]);

  const finalize = (commit: boolean) => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;
    if (!commit) {
      onCancelRef.current();
      return;
    }
    commitContent(objectRef.current, editorRef.current);
  };

  useImperativeHandle(ref, () => ({ commit: () => finalize(true) }));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      finalize(false);
      return;
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      finalize(true);
    }
  };

  const handleBlur = () => {
    finalize(true);
  };

  return (
    <div
      ref={editorRef}
      role="textbox"
      aria-label="Edit text"
      aria-multiline="true"
      contentEditable
      suppressContentEditableWarning
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      onPointerDown={(e) => e.stopPropagation()}
      className={`fixed outline-hidden ring-2 ring-indigo-500 rounded-xs ${
        sticky ? 'overflow-auto' : 'bg-white/95 px-1 py-0 overflow-hidden'
      } ${object.wrap ? 'whitespace-pre-wrap wrap-break-word' : 'whitespace-pre'}`}
      style={{
        ...(sticky
          ? {
              backgroundColor: sticky.fill,
              padding: `${STICKY_PAD * scaleY}px ${STICKY_PAD * scaleX}px`,
              height: `${heightPx}px`,
            }
          : {}),
        left: `${leftPx}px`,
        top: `${topPx}px`,
        width: object.wrap ? `${widthPx}px` : undefined,
        minWidth: object.wrap ? undefined : `${Math.max(fontSizePx * 2, 32)}px`,
        maxWidth: object.wrap ? undefined : `calc(100vw - ${leftPx}px)`,
        minHeight: `${Math.max(heightPx, fontSizePx * LINE_HEIGHT_RATIO)}px`,
        boxSizing: 'border-box',
        fontFamily: object.fontFamily,
        fontSize: `${fontSizePx}px`,
        lineHeight: LINE_HEIGHT_RATIO,
        color: object.color,
        zIndex: 2147483000,
      }}
    />
  );
};
