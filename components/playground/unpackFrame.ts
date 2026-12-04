import type { SketchFrame, SketchPiece } from '@/types/sketch';
import { loadCopyIndex } from '@/utils/copyIndex';
import { newSketchId } from '@/utils/sketch';
import { unpackWidget } from '@/utils/unpackWidget';
import { widgetSourceFile } from '@/utils/widgetSourceFile';
import { PIECE_MANIFEST } from '@/config/pieceManifest';
import { lucideIconByName } from './pieceHelpers';

/** Gap between a working widget's Frame and its Unpacked copy, in canvas pixels. */
const UNPACK_GAP = 80;

/** The element to Unpack inside a working widget's page. */
export const findWidgetRoot = (doc: Document): HTMLElement | null =>
  doc.querySelector<HTMLElement>(
    '[data-playground-widget-root] [data-draggable-window]'
  ) ?? doc.querySelector<HTMLElement>('[data-draggable-window]');

/** Unpacks a working widget Frame into a new Frame beside it (plan D28). */
export async function unpackFrame(
  frame: SketchFrame,
  doc: Document
): Promise<{ frame: SketchFrame; pieces: SketchPiece[]; truncated: boolean }> {
  if (frame.content.kind !== 'widget') {
    throw new Error('Only a working widget can be unpacked');
  }
  const root = findWidgetRoot(doc);
  if (!root) throw new Error('The widget has not finished loading');
  const { widgetType, fixture } = frame.content;
  const [index, sourceFile] = await Promise.all([
    loadCopyIndex(),
    widgetSourceFile(widgetType).catch(() => undefined),
  ]);
  const id = newSketchId();
  const stats = { truncated: false };
  const pieces = unpackWidget(root, id, widgetType, {
    matchCopy: (text) => index.match(text, widgetType),
    sourceFile,
    iconExists: (name) => lucideIconByName(name) !== null,
    hasIconProp: (component) =>
      Object.hasOwn(PIECE_MANIFEST, component) &&
      PIECE_MANIFEST[component as keyof typeof PIECE_MANIFEST].props.some(
        (p) => p.name === 'icon'
      ),
    stats,
  });
  const w = pieces[0]?.w ?? frame.w;
  const h = pieces[0]?.h ?? frame.h;
  return {
    frame: {
      id,
      name: `${frame.name} unpacked`,
      x: frame.x + frame.w + UNPACK_GAP,
      y: frame.y,
      w,
      h,
      content: { kind: 'unpacked', widgetType, fixture },
      showChrome: false,
      showSettings: false,
      sizesDesignedAt: [{ w, h }],
      ...(frame.fill ? { fill: frame.fill } : {}),
    },
    pieces,
    truncated: stats.truncated,
  };
}
