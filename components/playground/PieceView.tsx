// Draws one Piece and its children with their real token classes (D18 to D21).
import React from 'react';
import { icons, type LucideIcon } from 'lucide-react';
import { join, pieceLook, textContent } from './pieceStyle';
import type { SketchPiece } from '@/types/sketch';
import { frameClipPath, type FrameBox } from './frameClip';
import type { PiecePropValue } from '@/config/pieceManifest';
import { ComponentPiece } from './ComponentPiece';
import { ShapeView } from './ShapeView';
import { InPlaceText } from './InPlaceText';
import { useTextEdit } from './textEditing';

const ALIGN_CLASS = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
} as const;
const JUSTIFY_CLASS = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
} as const;

interface Props {
  piece: SketchPiece;
  childrenOf: (parentId: string) => SketchPiece[];
  /** True when the parent lays this Piece out in a row or column. */
  inFlow: boolean;
  parentAlign?: 'start' | 'center' | 'end' | 'stretch';
  parentRow?: boolean;
  onPointerDown: (e: React.PointerEvent, piece: SketchPiece) => void;
  onHover: (id: string | null) => void;
  onDoubleClick: (piece: SketchPiece, e: React.MouseEvent) => void;
  onComponentProps?: (
    id: string,
    props: Record<string, PiecePropValue>
  ) => void;
  /** In a Packed Frame's preview, so canvas tools never mistake it for the Piece on its own Frame. */
  preview?: boolean;
  /** A top Piece's Frame, so one inside it keeps the Frame's rounded corners. */
  frameBox?: FrameBox;
}

export const PieceView: React.FC<Props> = ({
  piece,
  childrenOf,
  inFlow,
  parentAlign,
  parentRow,
  onPointerDown,
  onHover,
  onDoubleClick,
  onComponentProps,
  preview = false,
  frameBox,
}) => {
  const textEdit = useTextEdit(piece.id);
  const stretch = inFlow && parentAlign === 'stretch';
  const position: React.CSSProperties = inFlow
    ? {
        width: stretch && !parentRow ? undefined : piece.w,
        height: stretch && parentRow ? undefined : piece.h,
        flex: 'none',
        alignSelf: stretch ? 'stretch' : undefined,
      }
    : {
        position: 'absolute',
        left: piece.x,
        top: piece.y,
        width: piece.w,
        height: piece.h,
        clipPath:
          frameBox && !piece.style?.turn
            ? frameClipPath(piece, frameBox)
            : undefined,
      };

  const kids =
    piece.kind === 'box' || piece.kind === 'component'
      ? childrenOf(piece.id)
      : [];
  const layout = piece.layout;
  const childNodes = kids.map((c) => (
    <PieceView
      key={c.id}
      piece={c}
      childrenOf={childrenOf}
      inFlow={!!layout}
      parentAlign={layout?.align}
      parentRow={layout?.direction === 'row'}
      onPointerDown={onPointerDown}
      onHover={onHover}
      onDoubleClick={onDoubleClick}
      onComponentProps={onComponentProps}
      preview={preview}
    />
  ));

  const look = pieceLook(piece.style);
  const common = {
    [preview ? 'data-preview-piece-id' : 'data-piece-id']: piece.id,
    onPointerDown: (e: React.PointerEvent) => onPointerDown(e, piece),
    onPointerEnter: () => onHover(piece.id),
    onPointerLeave: () => onHover(null),
    onDoubleClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      onDoubleClick(piece, e);
    },
  };

  switch (piece.kind) {
    case 'box':
      return (
        <div
          {...common}
          style={{ ...position, ...look.style }}
          className={join(
            look.className,
            'box-border',
            layout
              ? join(
                  'flex',
                  layout.direction === 'row' ? 'flex-row' : 'flex-col',
                  layout.gap,
                  layout.align && ALIGN_CLASS[layout.align],
                  layout.justify && JUSTIFY_CLASS[layout.justify]
                )
              : 'relative'
          )}
        >
          {piece.picture && (
            // An <img> shows the copied picture without running anything in it.
            <img
              src={piece.picture}
              style={{ borderRadius: 'inherit' }}
              alt=""
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
          )}
          {childNodes}
        </div>
      );
    case 'line':
    case 'divider':
      return (
        <div
          {...common}
          style={{ ...position, ...look.style }}
          className={join(look.className, 'box-border')}
        />
      );
    case 'text':
      if (textEdit && !preview)
        return (
          <InPlaceText
            piece={piece}
            edit={textEdit}
            dataAttr={{ 'data-piece-id': piece.id }}
            style={{ ...position, ...look.style }}
            className={join(
              look.className,
              'box-border',
              !piece.style?.wrap && 'whitespace-pre-wrap break-words'
            )}
          />
        );
      return (
        <div
          {...common}
          style={{ ...position, ...look.style }}
          className={join(
            look.className,
            'box-border',
            !piece.style?.overflow && 'overflow-hidden',
            !piece.style?.wrap && 'whitespace-pre-wrap break-words'
          )}
        >
          {textContent(piece)}
        </div>
      );
    case 'icon': {
      const size = Math.min(piece.w, piece.h);
      const icon = (icons as Record<string, LucideIcon | undefined>)[
        piece.icon
      ];
      // Lucide sets fill and stroke width on the <svg> itself, so they go in as props.
      const { fill, strokeWidth, ...wrapper } = look.style;
      return (
        <div
          {...common}
          style={{ ...position, ...wrapper }}
          className={join(look.className, 'flex items-center justify-center')}
        >
          {icon
            ? React.createElement(icon, {
                width: size,
                height: size,
                'aria-hidden': true,
                ...(fill ? { fill } : {}),
                ...(strokeWidth ? { strokeWidth } : {}),
              })
            : null}
        </div>
      );
    }
    case 'shape':
      return (
        <div {...common} style={position} className="relative">
          <ShapeView piece={piece} />
        </div>
      );
    case 'component':
      return (
        <div {...common} style={position} className="relative">
          <ComponentPiece
            piece={piece}
            onPropsChange={(props) => onComponentProps?.(piece.id, props)}
          />
          {childNodes}
        </div>
      );
  }
};
