import type { DrawableObject, Point } from '@/types';

type Raw = Record<string, unknown>;

interface ObjectDoc {
  id: string;
  data: () => unknown;
}

const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null;
const numbers = (o: Raw, ...keys: string[]) =>
  keys.every((key) => Number.isFinite(o[key]));
const strings = (o: Raw, ...keys: string[]) =>
  keys.every((key) => typeof o[key] === 'string');
const optionalString = (o: Raw, key: string) =>
  o[key] === undefined || typeof o[key] === 'string';

const isPoint = (p: unknown): p is Point => isRaw(p) && numbers(p, 'x', 'y');

const hasKindShape = (o: Raw): boolean => {
  switch (o.kind) {
    case 'path':
      return (
        Array.isArray(o.points) &&
        o.points.every(isPoint) &&
        strings(o, 'color') &&
        numbers(o, 'width')
      );
    case 'rect':
    case 'ellipse':
      return (
        numbers(o, 'x', 'y', 'w', 'h', 'strokeWidth') &&
        strings(o, 'stroke') &&
        optionalString(o, 'fill')
      );
    case 'line':
    case 'arrow':
      return (
        numbers(o, 'x1', 'y1', 'x2', 'y2', 'strokeWidth') &&
        strings(o, 'stroke')
      );
    case 'text':
      return (
        numbers(o, 'x', 'y', 'w', 'h', 'fontSize') &&
        strings(o, 'content', 'fontFamily', 'color') &&
        (o.sticky === undefined ||
          (isRaw(o.sticky) && strings(o.sticky, 'fill')))
      );
    case 'image':
      return numbers(o, 'x', 'y', 'w', 'h') && strings(o, 'src');
    default:
      return false;
  }
};

const isDrawable = (o: Raw): boolean =>
  numbers(o, 'z') &&
  (o.rotation === undefined || numbers(o, 'rotation')) &&
  hasKindShape(o);

export const readDrawingObjects = (
  docs: readonly ObjectDoc[]
): DrawableObject[] =>
  docs
    .map((d): Raw => ({ ...(d.data() as Raw), id: d.id }))
    .filter((o) => o.authorUid === undefined || isDrawable(o))
    .map((o) => o as unknown as DrawableObject)
    .sort((a, b) => a.z - b.z);
