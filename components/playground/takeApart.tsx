// Edit pieces: a component Piece turned into the Pieces it draws, as Unpack does for a widget's own components.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import {
  COMPONENT_FRAME_ID,
  MAX_COMPONENT_PIECES,
  type ComponentPiece as ComponentPieceData,
  type Sketch,
  type SketchFrame,
  type SketchPiece,
} from '@/types/sketch';
import { unpackWidget } from '@/utils/unpackWidget';
import { PIECE_MANIFEST } from '@/config/pieceManifest';
import { ComponentPiece } from './ComponentPiece';
import { lucideIconByName } from './pieceHelpers';
import { pieceLabel } from './pieceStyle';
import { replaceWithComponent } from './savedComponents';
import { drawsBox } from './clickTarget';

type Parts = { pieces: SketchPiece[] };

const plainBox = (p: SketchPiece) =>
  p.kind === 'box' && !drawsBox(p) && !p.layout && !p.picture;

/** The component's Pieces read from its drawn element, top ones placed from the component's corner. */
export function partsFromElement(
  el: HTMLElement,
  piece: Pick<ComponentPieceData, 'component' | 'name' | 'kind' | 'props'>,
  frame: SketchFrame,
  zoom: number,
  measure = true
): Parts | null {
  const widgetType =
    frame.content.kind === 'widget' ? frame.content.widgetType : null;
  // Origin needs a widget type; on a plain Frame it is dropped below.
  const read = unpackWidget(el, COMPONENT_FRAME_ID, widgetType ?? 'text', {
    scale: zoom,
    flows: false,
    measure,
    components: 'parts',
    maxPieces: MAX_COMPONENT_PIECES,
    iconExists: (name) => lucideIconByName(name) !== null,
    hasIconProp: (component) =>
      Object.hasOwn(PIECE_MANIFEST, component) &&
      PIECE_MANIFEST[component as keyof typeof PIECE_MANIFEST].props.some(
        (p) => p.name === 'icon'
      ),
  });
  // New Pieces: Preview draws them over the live widget instead of looking for them on its page.
  let pieces = read.map((p): SketchPiece => {
    const { origin, ...rest } = p;
    return widgetType && origin?.file
      ? { ...rest, origin: { widgetType, file: origin.file } }
      : rest;
  });
  // The unpainted holder around a lone part adds nothing.
  for (;;) {
    const roots = pieces.filter((p) => p.parentId === null);
    if (roots.length !== 1 || !plainBox(roots[0])) break;
    const kids = pieces.filter((p) => p.parentId === roots[0].id);
    if (kids.length !== 1) break;
    const [root, kid] = [roots[0], kids[0]];
    pieces = pieces
      .filter((p) => p.id !== root.id)
      .map((p) =>
        p.id === kid.id
          ? { ...p, parentId: null, order: 0, x: root.x + p.x, y: root.y + p.y }
          : p
      );
  }
  const roots = pieces.filter((p) => p.parentId === null);
  if (!roots.length) return null;
  if (roots.length === 1) {
    const name = pieceLabel(piece as SketchPiece);
    pieces = pieces.map((p) => (p.id === roots[0].id ? { ...p, name } : p));
  }
  return { pieces };
}

/** Draws a component Piece out of sight in the Frame it sits in, and reads its Pieces from there. */
export function componentParts(
  piece: ComponentPieceData,
  frame: SketchFrame,
  body: HTMLElement,
  zoom: number
): Parts | null {
  // Hidden on a wrapper, so the read component keeps its own look.
  const shield = body.ownerDocument.createElement('div');
  shield.setAttribute('aria-hidden', 'true');
  shield.dataset.sketchPicture = 'exclude';
  Object.assign(shield.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    opacity: '0',
    pointerEvents: 'none',
  });
  const host = body.ownerDocument.createElement('div');
  Object.assign(host.style, {
    position: 'relative',
    width: `${piece.w}px`,
    height: `${piece.h}px`,
  });
  shield.appendChild(host);
  body.appendChild(shield);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(<ComponentPiece piece={piece} />));
    return partsFromElement(host, piece, frame, zoom);
  } catch {
    // A component that can't be drawn here stays whole.
    return null;
  } finally {
    root.unmount();
    shield.remove();
  }
}

/** Swaps a component Piece for its parts in place, keeping its name, link, pins and the Pieces inside it; null when they can't be kept. */
export function swapForParts(
  s: Sketch,
  id: string,
  parts: Parts
): { sketch: Sketch; ids: string[] } | null {
  const old = s.pieces.find((p) => p.id === id);
  if (!old) return null;
  const roots = parts.pieces.filter((p) => p.parentId === null);
  const kids = s.pieces.filter((p) => p.parentId === id);
  if (roots.length !== 1 && (kids.length || old.link || old.pins)) return null;
  const root = roots[0];
  const kept: SketchPiece[] = parts.pieces.map((p) =>
    p.id === root.id
      ? {
          ...p,
          ...(old.name ? { name: old.name } : {}),
          ...(old.link ? { link: old.link } : {}),
          ...(old.pins ? { pins: old.pins } : {}),
        }
      : p
  );
  const kidIds = new Set(kids.map((k) => k.id));
  // Lifted for the swap, so removing the component leaves them.
  const lifted = {
    ...s,
    pieces: s.pieces.map((p) =>
      kidIds.has(p.id) ? { ...p, parentId: old.parentId } : p
    ),
  };
  const r = replaceWithComponent(lifted, id, { pieces: kept });
  const newRoot = r.ids[0];
  if (!kids.length || !newRoot) return r;
  return {
    ids: r.ids,
    sketch: {
      ...r.sketch,
      pieces: r.sketch.pieces.map((p) =>
        kidIds.has(p.id)
          ? {
              ...p,
              parentId: newRoot,
              x: p.x - root.x,
              y: p.y - root.y,
            }
          : p
      ),
    },
  };
}
