// What an admin changed on an unpacked widget Frame, as edits the live widget's page can make to itself in Preview.
import type { PieceStyle, SketchPiece } from '@/types/sketch';
import { frameRects } from '@/utils/sketchChanges';
import { pieceLook } from './pieceStyle';

/** One change for one element on the live widget's page. */
export interface LiveEdit {
  /** The Piece the edit comes from. */
  id?: string;
  /** The element, from the page body (utils/unpackWidget elementPath); `#n` names a child text node, `~` the text inside it. */
  path: string;
  /** New words; '' empties them. */
  text?: string;
  /** Removed in Edit: hidden, keeping its room. */
  hide?: true;
  /** The Piece's look, and which style keys changed, so the page copies only those. */
  look?: { className: string; style: Record<string, string>; keys: string[] };
  /** New size in Frame pixels. */
  size?: { w: number; h: number };
  /** How far it moved on the Frame, so the page shifts it from where it sits now. */
  move?: { dx: number; dy: number };
}

/** Most edits one Frame sends; a Frame edited past this keeps the first ones. */
export const MAX_LIVE_EDITS = 400;

const STYLE_KEYS: readonly (keyof PieceStyle)[] = [
  'bg',
  'textColor',
  'border',
  'radius',
  'shadow',
  'padding',
  'font',
  'textSize',
  'weight',
  'align',
  'case',
  'tracking',
  'leading',
  'overflow',
  'wrap',
  'decoration',
  'opacity',
  'outline',
  'fill',
  'stroke',
  'backdrop',
  'turn',
];

/** A text part that is only words inside an element (a text node, or the words in a painted box). */
const wordsOnly = (path: string) => /(#\d+|~)$/.test(path);

/** Each Piece's page path from the body, following the Pieces it was unpacked inside. */
export function livePaths(base: readonly SketchPiece[]): Map<string, string> {
  const byId = new Map(base.map((p) => [p.id, p]));
  const out = new Map<string, string>();
  const resolve = (p: SketchPiece, depth: number): string | undefined => {
    if (out.has(p.id)) return out.get(p.id);
    const own = p.origin?.path;
    if (own === undefined || depth > 64) return undefined;
    let full: string | undefined;
    if (own.startsWith('/')) full = own;
    else {
      // The nearest Piece above it that knows its element.
      let up = p.parentId ? byId.get(p.parentId) : undefined;
      let at: string | undefined;
      while (up && !at) {
        at = resolve(up, depth + 1);
        if (!at) up = up.parentId ? byId.get(up.parentId) : undefined;
      }
      if (at && !wordsOnly(at))
        full =
          own.startsWith('#') || own === '~' ? `${at}${own}` : `${at}/${own}`;
    }
    if (full) out.set(p.id, full);
    return full;
  };
  for (const p of base) resolve(p, 0);
  return out;
}

/** Edits that make the live widget look like its edited Pieces; empty when the Frame wasn't unpacked with paths. */
export function liveEdits(
  base: readonly SketchPiece[] | undefined,
  pieces: readonly SketchPiece[]
): LiveEdit[] {
  if (!base?.length) return [];
  const paths = livePaths(base);
  if (!paths.size) return [];
  const now = new Map(pieces.map((p) => [p.id, p]));
  const was0 = new Map(base.map((p) => [p.id, p]));
  const wasAt = frameRects(base);
  const nowAt = frameRects(pieces);
  const out: LiveEdit[] = [];
  for (const was of base) {
    const path = paths.get(was.id);
    if (!path) continue;
    const p = now.get(was.id);
    if (!p) {
      // A removed group hides once, at its top.
      const parent = was.parentId ? was0.get(was.parentId) : undefined;
      if (parent && !now.has(parent.id) && paths.has(parent.id)) continue;
      out.push(wordsOnly(path) ? { path, text: '' } : { path, hide: true });
      continue;
    }
    if (p.kind !== was.kind) continue;
    const edit: LiveEdit = { id: p.id, path };
    if (p.kind === 'text' && was.kind === 'text' && p.text !== was.text)
      edit.text = p.text;
    const keys = STYLE_KEYS.filter(
      (k) => (was.style?.[k] ?? '') !== (p.style?.[k] ?? '')
    );
    if (keys.length) {
      const look = pieceLook(p.style);
      edit.look = {
        className: look.className,
        style: look.style as Record<string, string>,
        keys,
      };
    }
    // Words alone can't be moved or sized apart from their element.
    if (!wordsOnly(path) && !(was.style?.turn ?? '').includes('rotate')) {
      const a = wasAt.get(was.id);
      const b = nowAt.get(p.id);
      if (
        p.kind !== 'text' &&
        (Math.abs(p.w - was.w) > 0.5 || Math.abs(p.h - was.h) > 0.5)
      )
        edit.size = { w: p.w, h: p.h };
      if (a && b && (Math.abs(b.x - a.x) > 0.5 || Math.abs(b.y - a.y) > 0.5))
        edit.move = { dx: b.x - a.x, dy: b.y - a.y };
      // A resized part stays where its corner was, as it does in Edit.
      else if (edit.size) edit.move = { dx: 0, dy: 0 };
    }
    if (Object.keys(edit).length > 2) out.push(edit);
    if (out.length >= MAX_LIVE_EDITS) break;
  }
  return out;
}

/** Pieces added in Edit, lifted to the Frame's top level where they show, to draw over the live widget. */
export function addedPieces(
  base: readonly SketchPiece[] | undefined,
  pieces: readonly SketchPiece[]
): SketchPiece[] {
  if (!base?.length) return [];
  const was = new Set(base.map((p) => p.id));
  const added = pieces.filter((p) => !was.has(p.id));
  if (!added.length) return [];
  const isAdded = new Set(added.map((p) => p.id));
  const at = frameRects(pieces);
  return added.map((p) =>
    p.parentId && isAdded.has(p.parentId)
      ? p
      : {
          ...p,
          parentId: null,
          x: at.get(p.id)?.x ?? p.x,
          y: at.get(p.id)?.y ?? p.y,
        }
  );
}
