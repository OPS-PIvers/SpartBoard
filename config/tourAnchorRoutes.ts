import {
  TOUR_SURFACES,
  type TourSurfaceDef,
  type TourSurfaceKind,
  type TourSurfaceNeed,
} from './tourSurfaces';
import { TOUR_ANCHOR_SURFACES } from './tourAnchorSurfaces.generated';
import {
  isSideMenuAnchor,
  parseTourAnchorRef,
  tourAnchorRef,
} from './tourAnchors';

export interface TourAnchorRoute {
  surface: string;
  kind: TourSurfaceKind;
  label: string;
  widgetType?: string;
  url?: string;
  path: string[];
  needs: TourSurfaceNeed[];
}

const MAX_DEPTH = 12;

export function innerReveal(
  def: TourSurfaceDef | undefined,
  id: string
): { reveal?: string; also: string[] } {
  const v = def?.inner?.[id];
  if (v === undefined) return { also: [] };
  if (typeof v === 'string') return { reveal: v, also: [] };
  const [reveal, ...also] = v;
  return { reveal, also };
}

export function revealChain(
  def: TourSurfaceDef | undefined,
  id: string
): string[] {
  const chain: string[] = [];
  const seen = new Set([id]);
  for (
    let next = innerReveal(def, id).reveal;
    next && !seen.has(parseTourAnchorRef(next).id);
    next = innerReveal(def, parseTourAnchorRef(next).id).reveal
  ) {
    seen.add(parseTourAnchorRef(next).id);
    chain.unshift(next);
  }
  return chain;
}

type AnchorSurfaces = Readonly<Record<string, readonly string[]>>;

export function openerSurface(
  def: TourSurfaceDef,
  anchorSurfaces: AnchorSurfaces = TOUR_ANCHOR_SURFACES
): string | undefined {
  if (!def.opensWith) return undefined;
  if (def.parent) return def.parent;
  const on = anchorSurfaces[parseTourAnchorRef(def.opensWith).id];
  return on?.length === 1 ? on[0] : undefined;
}

export function surfacePath(
  surfaceId: string,
  anchorSurfaces: AnchorSurfaces = TOUR_ANCHOR_SURFACES
): {
  path: string[];
  needs: TourSurfaceNeed[];
} | null {
  const path: string[] = [];
  const needs = new Set<TourSurfaceNeed>();
  const seen = new Set<string>();
  let id: string | undefined = surfaceId;
  while (id) {
    if (seen.has(id) || seen.size > MAX_DEPTH) return null;
    seen.add(id);
    const def: TourSurfaceDef | undefined = TOUR_SURFACES[id];
    if (!def) return null;
    def.needs?.forEach((n) => needs.add(n));
    if (def.openerMissing) return null;
    if (!def.opensWith) break;
    path.unshift(def.opensWith);
    id = openerSurface(def, anchorSurfaces);
    if (!id) return null;
    path.unshift(
      ...revealChain(TOUR_SURFACES[id], parseTourAnchorRef(def.opensWith).id)
    );
  }
  return { path, needs: [...needs] };
}

export function surfaceShowing(
  ref: string,
  shows: (anchorId: string) => boolean,
  anchorSurfaces: AnchorSurfaces = TOUR_ANCHOR_SURFACES
): boolean {
  const { id } = parseTourAnchorRef(ref);
  const on = new Set(anchorSurfaces[id] ?? []);
  return Object.entries(anchorSurfaces).some(
    ([other, surfaces]) =>
      other !== id && surfaces.some((s) => on.has(s)) && shows(other)
  );
}

export function tourAnchorRoutes(ref: string): TourAnchorRoute[] {
  const { id } = parseTourAnchorRef(ref);
  return (TOUR_ANCHOR_SURFACES[id] ?? []).flatMap((surface) => {
    const def = TOUR_SURFACES[surface];
    const reach = def ? surfacePath(surface) : null;
    if (!def || !reach) return [];
    const inner = revealChain(def, id);
    return [
      {
        surface,
        kind: def.kind,
        label: def.label,
        ...(def.widgetType ? { widgetType: def.widgetType } : {}),
        ...(def.url ? { url: def.url } : {}),
        path: [...reach.path, ...inner],
        needs: reach.needs,
      },
    ];
  });
}

const CARD_ROW_KEY = /^(row-\d+)-item-([^.]+)/;

const ROW_KEYED_IDS = new Set([
  'library-shell.card-menu-item',
  'library-shell.card-side-menu',
  'library-shell.card-side-menu-item',
]);

function ownCardRoutes(ref: string): TourAnchorRoute[] | null {
  const { id, widgetType, fieldKey } = parseTourAnchorRef(ref);
  if (!ROW_KEYED_IDS.has(id) || !widgetType) return null;
  const match = CARD_ROW_KEY.exec(fieldKey ?? '');
  if (!match) return null;
  const [, row, parent] = match;
  const keyed: Readonly<Record<string, string>> = {
    'library-shell.card-menu': tourAnchorRef(
      'library-shell.card-menu',
      widgetType,
      row
    ),
    'library-shell.card-side-menu': tourAnchorRef(
      'library-shell.card-side-menu',
      widgetType,
      `${row}-item-${parent}`
    ),
  };
  return tourAnchorRoutes(ref).map((route) => ({
    ...route,
    path: route.path.map((step) => keyed[step] ?? step),
  }));
}

export function tourAnchorHealRoutes(ref: string): TourAnchorRoute[] {
  const { id } = parseTourAnchorRef(ref);
  const own = ownCardRoutes(ref);
  if (own) return own;
  return tourAnchorRoutes(ref).flatMap((route) => {
    const def = TOUR_SURFACES[route.surface];
    const reach = route.path.slice(
      0,
      route.path.length - revealChain(def, id).length
    );
    const sides = innerReveal(def, id)
      .also.filter(isSideMenuAnchor)
      .map((opener) => ({
        ...route,
        path: [
          ...reach,
          ...revealChain(def, parseTourAnchorRef(opener).id),
          opener,
        ],
      }));
    return [route, ...sides];
  });
}
