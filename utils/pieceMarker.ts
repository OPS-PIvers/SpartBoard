// Marks a shared component's root so Playground Unpack can turn it back into a real Piece (plan D28).

export type PiecePropValue = string | number | boolean | null;

export const PIECE_ATTR = 'data-piece';
export const PIECE_PROPS_ATTR = 'data-piece-props';
export const PIECE_TEXT_ATTR = 'data-piece-text';

export interface PieceMarkerAttrs {
  'data-piece'?: string;
  'data-piece-props'?: string;
  'data-piece-text'?: string;
}

// Markers only render where Unpack reads them (the working-widget page), plus dev and tests.
const MARKERS_ON =
  import.meta.env.DEV ||
  import.meta.env.MODE === 'test' ||
  (typeof window !== 'undefined' &&
    window.location.pathname === '/playground-widget');

const NO_MARKER: PieceMarkerAttrs = {};

/** Spread on a shared component's root element; textProp names the prop Unpack fills from the element's text. */
export function pieceMarker(
  component: string,
  props: Record<string, PiecePropValue | undefined> = {},
  textProp?: string
): PieceMarkerAttrs {
  if (!MARKERS_ON) return NO_MARKER;
  const kept: Record<string, PiecePropValue> = {};
  for (const [k, v] of Object.entries(props)) if (v !== undefined) kept[k] = v;
  return {
    'data-piece': component,
    ...(Object.keys(kept).length
      ? { 'data-piece-props': JSON.stringify(kept) }
      : {}),
    ...(textProp ? { 'data-piece-text': textProp } : {}),
  };
}

/** Reads a marker back; malformed or non-scalar props are dropped. */
export function readPieceMarker(el: Element): {
  component: string;
  props: Record<string, PiecePropValue>;
  textProp?: string;
} | null {
  const component = el.getAttribute(PIECE_ATTR);
  if (!component) return null;
  const props: Record<string, PiecePropValue> = {};
  const raw = el.getAttribute(PIECE_PROPS_ATTR);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        for (const [k, v] of Object.entries(
          parsed as Record<string, unknown>
        )) {
          if (
            v === null ||
            typeof v === 'string' ||
            typeof v === 'boolean' ||
            (typeof v === 'number' && Number.isFinite(v))
          ) {
            props[k] = v;
          }
        }
      }
    } catch {
      // A bad JSON marker still names the component.
    }
  }
  const textProp = el.getAttribute(PIECE_TEXT_ATTR) ?? undefined;
  return textProp ? { component, props, textProp } : { component, props };
}
