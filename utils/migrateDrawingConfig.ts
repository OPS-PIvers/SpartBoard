import {
  DrawableObject,
  DrawingBackground,
  DrawingConfig,
  DrawingPage,
  Path,
  PathObject,
  ShapeTool,
} from '@/types';
import { uniqueSeededId } from './uniqueSeededId';

export type MigratedDrawingConfig = DrawingConfig & {
  pages: DrawingPage[];
  currentPage: number;
  activeTool: ShapeTool;
  shapeFill: boolean;
};

const VALID_TOOLS: readonly ShapeTool[] = [
  'pen',
  'eraser',
  'rect',
  'ellipse',
  'line',
  'arrow',
  'text',
  'select',
  'highlighter',
  'laser',
  'sticky',
];

const VALID_BACKGROUNDS: readonly DrawingBackground[] = [
  'blank',
  'grid',
  'lines',
  'dots',
];

const sanitizeBackground = (
  value: unknown,
  fallback: DrawingBackground
): DrawingBackground => {
  if (
    typeof value === 'string' &&
    VALID_BACKGROUNDS.includes(value as DrawingBackground)
  ) {
    return value as DrawingBackground;
  }
  return fallback;
};

const fallbackId = (idSeed: string | undefined, suffix: string): string =>
  idSeed ? `${idSeed}-${suffix}` : crypto.randomUUID();

export const migrateDrawingConfig = (
  raw: DrawingConfig | undefined | null,
  idSeed?: string
): MigratedDrawingConfig => {
  if (!raw || typeof raw !== 'object') {
    return {
      pages: [
        { id: fallbackId(idSeed, 'page-0'), objects: [], background: 'blank' },
      ],
      currentPage: 0,
      activeTool: 'pen',
      shapeFill: false,
    };
  }

  const { paths, mode: _mode, ...rest } = raw;

  const isLegacyEraser = rest.color === 'eraser';
  const rawActiveTool = isLegacyEraser ? 'eraser' : rest.activeTool;
  const color = isLegacyEraser ? undefined : rest.color;
  const activeTool: ShapeTool =
    rawActiveTool && VALID_TOOLS.includes(rawActiveTool)
      ? rawActiveTool
      : 'pen';
  const shapeFill = rest.shapeFill ?? false;

  const widgetDefaultBackground = sanitizeBackground(rest.background, 'blank');
  let pages: DrawingPage[];
  if (Array.isArray(raw.pages) && raw.pages.length > 0) {
    const hasOwnId = (p: DrawingPage | undefined): p is DrawingPage =>
      typeof p?.id === 'string' && p.id.length > 0;
    const takenPageIds = new Set(raw.pages.filter(hasOwnId).map((p) => p.id));
    pages = raw.pages.map((p, pageIndex) => {
      const objects = Array.isArray(p?.objects) ? p.objects : [];
      const id = hasOwnId(p)
        ? p.id
        : idSeed
          ? uniqueSeededId(`${idSeed}-page-${pageIndex}`, takenPageIds)
          : crypto.randomUUID();
      const background = sanitizeBackground(
        p?.background,
        widgetDefaultBackground
      );
      return { id, objects, background };
    });
  } else {
    let singlePageObjects: DrawableObject[];
    if (Array.isArray(raw.objects) && raw.objects.length > 0) {
      singlePageObjects = raw.objects;
    } else {
      const migratedFromPaths: PathObject[] = Array.isArray(paths)
        ? paths.reduce<PathObject[]>((acc, p, idx) => {
            if (!isValidLegacyPath(p)) return acc;
            acc.push({
              id: fallbackId(idSeed, `path-${idx}`),
              kind: 'path',
              z: idx,
              points: p.points,
              color: p.color,
              width: p.width,
            });
            return acc;
          }, [])
        : [];
      singlePageObjects = migratedFromPaths;
    }
    pages = [
      {
        id: fallbackId(idSeed, 'page-0'),
        objects: singlePageObjects,
        background: widgetDefaultBackground,
      },
    ];
  }

  const rawCurrent =
    typeof raw.currentPage === 'number' && Number.isFinite(raw.currentPage)
      ? raw.currentPage
      : 0;
  const currentPage = Math.max(0, Math.min(rawCurrent, pages.length - 1));

  const { objects: _legacyObjects, pages: _legacyPages, ...restClean } = rest;

  return {
    ...restClean,
    color,
    activeTool,
    shapeFill,
    pages,
    currentPage,
  };
};

const isValidLegacyPath = (p: unknown): p is Path => {
  if (!p || typeof p !== 'object') return false;
  const candidate = p as Partial<Path>;
  return (
    Array.isArray(candidate.points) &&
    candidate.points.length > 0 &&
    typeof candidate.color === 'string' &&
    typeof candidate.width === 'number'
  );
};

export const emptyDrawingConfig = (): MigratedDrawingConfig => ({
  pages: [{ id: crypto.randomUUID(), objects: [], background: 'blank' }],
  currentPage: 0,
  activeTool: 'pen',
  shapeFill: false,
});

export const nextZ = (objects: readonly DrawableObject[]): number => {
  if (objects.length === 0) return 0;
  let max = objects[0].z;
  for (let i = 1; i < objects.length; i++) {
    if (objects[i].z > max) max = objects[i].z;
  }
  return max + 1;
};
