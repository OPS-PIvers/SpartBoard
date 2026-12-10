// Typing a text Piece's words straight onto the canvas, like a Slides or Canva text box.
import React, { useLayoutEffect, useRef } from 'react';
import type { TextPiece } from '@/types/sketch';
import {
  isOneLineText,
  selectWordAt,
  typedText,
  type TextEdit,
} from './textEditing';

interface Props {
  piece: TextPiece;
  edit: TextEdit;
  style: React.CSSProperties;
  className: string;
  dataAttr: Record<string, string>;
}

/** The text Piece itself, made typeable; it grows while the words outgrow it, sideways for one-line text. */
export const InPlaceText: React.FC<Props> = ({
  piece,
  edit,
  style,
  className,
  dataAttr,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const latest = useRef({ piece, edit });
  useLayoutEffect(() => {
    latest.current = { piece, edit };
  });

  const finish = () => {
    const el = ref.current;
    if (done.current || !el) return;
    done.current = true;
    const { piece: p, edit: e } = latest.current;
    const text = typedText(el);
    e.onDone(p.id, text === p.text ? null : text, {
      w: Math.ceil(el.offsetWidth),
      h: Math.ceil(el.offsetHeight),
    });
  };
  const finishRef = useRef(finish);
  useLayoutEffect(() => {
    finishRef.current = finish;
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = latest.current.piece.text;
    // autoFocus would scroll the canvas to the box.
    el.focus({ preventScroll: true });
    selectWordAt(el, latest.current.edit.at);
    // Ends the typing before any other press on the page acts, so that press starts from the saved words.
    const onPress = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) finishRef.current();
    };
    window.addEventListener('pointerdown', onPress, true);
    return () => window.removeEventListener('pointerdown', onPress, true);
  }, []);

  return (
    // no-tour-anchor: the words of a text Piece being typed on the canvas
    <div
      {...dataAttr}
      ref={ref}
      role="textbox"
      aria-multiline
      aria-label="Text"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
      data-in-place-text=""
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={finish}
      style={{
        ...style,
        ...(isOneLineText(piece.style?.wrap)
          ? { width: 'max-content', minWidth: piece.w }
          : {}),
        height: undefined,
        minHeight: piece.h,
        overflow: 'visible',
        textOverflow: 'clip',
        cursor: 'text',
        outline: `${1.5 / edit.zoom}px solid var(--brand-blue-primary, #2d3f89)`,
      }}
      // The canvas turns off text selection; typing needs it back.
      className={`${className} select-text`}
    />
  );
};
