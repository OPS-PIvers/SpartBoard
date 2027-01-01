import {
  COMPONENT_FRAME_ID,
  MAX_COMPONENT_PIECES,
  type SavedComponent,
  type SketchFrame,
  type SketchPiece,
} from '@/functions/src/shared/sketch/types';
import { widgetWindowSize } from './sketchOps';
import { drawsBox } from './clickTarget';
import { pieceLabel } from './pieceStyle';

export type WidgetPart = Pick<
  SavedComponent,
  'id' | 'name' | 'w' | 'h' | 'pieces'
> & {
  backdrop?: string;
  at: { x: number; y: number };
  sourceKey: string;
};

const MAX_PAGE_SHARE = 0.85;
const SAME_SHARE = 0.7;

const SEE_THROUGH =
  /(transparent|\/\d+$|\/\[|rgba\(|#[0-9a-f]{8}\]|#[0-9a-f]{4}\])/i;

const solidBg = (p: SketchPiece): string | undefined => {
  const bg = p.kind === 'box' ? p.style?.bg : undefined;
  if (!bg || !drawsBox(p)) return undefined;
  const fill = bg.split(/\s+/).find((c) => c.startsWith('bg-'));
  return fill && !SEE_THROUGH.test(fill) && !/^bg-(none|gradient)/.test(fill)
    ? fill
    : undefined;
};

const isPart = (p: SketchPiece, insidePart: boolean): boolean => {
  if (p.w < 1 || p.h < 1) return false;
  switch (p.kind) {
    case 'text':
      return !insidePart && p.text.trim() !== '';
    case 'icon':
      return !insidePart;
    case 'box':
      return !!p.name || !!p.picture || !!p.origin?.at || drawsBox(p);
    default:
      return true;
  }
};

const loose = (p: SketchPiece): SketchPiece => {
  const { origin, link: _link, ...rest } = p;
  void _link;
  const kept = { ...rest, frameId: COMPONENT_FRAME_ID } as SketchPiece;
  return origin
    ? {
        ...kept,
        origin: {
          widgetType: origin.widgetType,
          ...(origin.file ? { file: origin.file } : {}),
        },
      }
    : kept;
};

const MAX_NAME_TEXTS = 4;

const textsIn = (
  id: string,
  kids: (id: string) => SketchPiece[],
  out: string[] = []
): string[] => {
  for (const k of kids(id)) {
    if (out.length >= MAX_NAME_TEXTS) break;
    const t = k.kind === 'text' ? k.text.trim() : '';
    if (t && !out.includes(t)) out.push(t);
    textsIn(k.id, kids, out);
  }
  return out;
};

const firstIcon = (
  id: string,
  kids: (id: string) => SketchPiece[]
): string | null => {
  for (const k of kids(id)) {
    if (k.kind === 'icon') return k.icon;
    const deeper = firstIcon(k.id, kids);
    if (deeper) return deeper;
  }
  return null;
};

const partName = (
  p: SketchPiece,
  kids: (id: string) => SketchPiece[]
): string => {
  if (p.kind !== 'box') return pieceLabel(p);
  const words = textsIn(p.id, kids);
  if (!words.length && !p.name) {
    const icon = firstIcon(p.id, kids);
    if (icon) return icon;
  }
  const named = p.name ? [p.name, ...words] : words;
  return named.length ? named.join(' · ') : pieceLabel(p);
};

const showsAlone = (p: SketchPiece): boolean => {
  if (p.w < 1 || p.h < 1) return false;
  if (p.kind === 'text') return p.text.trim() !== '';
  if (p.kind === 'box') return !!p.picture || drawsBox(p);
  return true;
};

export function widgetParts(
  pieces: readonly SketchPiece[],
  page: { w: number; h: number },
  idPrefix: string,
  sourceKey = '',
  single = false
): WidgetPart[] {
  const byParent = new Map<string | null, SketchPiece[]>();
  for (const p of pieces) {
    const list = byParent.get(p.parentId) ?? [];
    list.push(p);
    byParent.set(p.parentId, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.order - b.order);
  const kids = (id: string) => byParent.get(id) ?? [];
  const subtree = (root: SketchPiece): SketchPiece[] => {
    const out = [root];
    for (let i = 0; i < out.length && out.length <= MAX_COMPONENT_PIECES; i++)
      out.push(...kids(out[i].id));
    return out;
  };
  const pageArea = Math.max(1, page.w * page.h);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const sameAsParent = (p: SketchPiece): boolean => {
    const up = p.parentId ? byId.get(p.parentId) : undefined;
    return p.kind === 'box' && !!up && p.w * p.h >= up.w * up.h * SAME_SHARE;
  };
  const seen = new Set<string>();
  const parts: WidgetPart[] = [];
  const visit = (
    p: SketchPiece,
    insidePart: boolean,
    backdrop: string | undefined,
    origin: { x: number; y: number },
    parentListed = false
  ) => {
    const at = { x: origin.x + p.x, y: origin.y + p.y };
    const part = single
      ? showsAlone(p)
      : isPart(p, insidePart) &&
        p.w * p.h <= pageArea * MAX_PAGE_SHARE &&
        !(parentListed && sameAsParent(p));
    if (part) {
      const tree = single ? [p] : subtree(p);
      if (tree.length <= MAX_COMPONENT_PIECES) {
        const ids = new Map(tree.map((t, i) => [t.id, `${i}`]));
        const local = tree.map((t, i) =>
          loose(
            i === 0
              ? { ...t, parentId: null, order: 0, x: 0, y: 0 }
              : { ...t, parentId: ids.get(t.parentId ?? '') ?? null }
          )
        );
        const key = JSON.stringify(
          local.map((t) => ({ ...t, id: ids.get(t.id) }))
        );
        if (!seen.has(key)) {
          seen.add(key);
          const n = parts.length;
          parts.push({
            id: `${idPrefix}-${n}`,
            name: partName(p, kids),
            ...(backdrop ? { backdrop } : {}),
            at: { x: Math.round(at.x), y: Math.round(at.y) },
            sourceKey,
            w: Math.max(1, Math.round(p.w)),
            h: Math.max(1, Math.round(p.h)),
            pieces: local.map((t) => ({
              ...t,
              id: `${idPrefix}-${n}-${ids.get(t.id)}`,
              parentId:
                t.parentId === null ? null : `${idPrefix}-${n}-${t.parentId}`,
            })),
          });
        }
      }
    }
    const under = solidBg(p) ?? backdrop;
    for (const k of kids(p.id))
      visit(k, insidePart || part, under, at, part && kids(p.id).length === 1);
  };
  for (const root of byParent.get(null) ?? [])
    visit(root, false, undefined, { x: 0, y: 0 });
  return parts;
}

export function widgetPartsKey(frame: SketchFrame): string | null {
  if (frame.content.kind !== 'widget') return null;
  const {
    unpack: _unpack,
    windowW: _w,
    windowH: _h,
    ...content
  } = frame.content;
  void _unpack;
  void _w;
  void _h;
  return JSON.stringify({
    content,
    win: widgetWindowSize(frame),
    chrome: frame.showChrome,
    settings: frame.showSettings,
    fill: frame.fill ?? null,
  });
}

export interface WidgetRead {
  components: WidgetPart[];
  pieces: WidgetPart[];
}

const readParts = new Map<string, WidgetRead>();

export const cachedWidgetParts = (key: string): WidgetRead | undefined =>
  readParts.get(key);

const MAX_READ = 6;

export const rememberWidgetParts = (key: string, read: WidgetRead): void => {
  readParts.delete(key);
  readParts.set(key, read);
  for (const old of readParts.keys()) {
    if (readParts.size <= MAX_READ) break;
    readParts.delete(old);
  }
};

export function findWidgetPart(id: string): WidgetPart | undefined {
  for (const read of readParts.values()) {
    const hit = [...read.components, ...read.pieces].find((p) => p.id === id);
    if (hit) return hit;
  }
  return undefined;
}
