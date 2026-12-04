import type { SketchFrame, SketchPiece } from '@/types/sketch';
import { loadCopyIndex } from '@/utils/copyIndex';
import { unpackWidget } from '@/utils/unpackWidget';
import { widgetSourceFile } from '@/utils/widgetSourceFile';
import { PIECE_MANIFEST } from '@/config/pieceManifest';
import { lucideIconByName } from './pieceHelpers';

/** The element to Unpack inside a working widget's page. */
export const findWidgetRoot = (doc: Document): HTMLElement | null =>
  doc.querySelector<HTMLElement>(
    '[data-playground-widget-root] [data-draggable-window]'
  ) ?? doc.querySelector<HTMLElement>('[data-draggable-window]');

/** The iframe document of a working widget Frame on the canvas. */
export const frameWidgetDocument = (frameId: string): Document | null =>
  document.querySelector<HTMLIFrameElement>(
    `[data-frame-body="${CSS.escape(frameId)}"] iframe`
  )?.contentDocument ?? null;

/** Reads a working widget's page into Pieces for the same Frame, placed exactly where the widget draws them (S3). */
export async function unpackFrame(
  frame: SketchFrame,
  doc: Document
): Promise<{ pieces: SketchPiece[]; truncated: boolean }> {
  if (frame.content.kind !== 'widget') {
    throw new Error('Only a working widget can be unpacked');
  }
  const root = findWidgetRoot(doc);
  if (!root) throw new Error('The widget has not finished loading');
  const { widgetType } = frame.content;
  const [index, sourceFile] = await Promise.all([
    loadCopyIndex(),
    widgetSourceFile(widgetType).catch(() => undefined),
  ]);
  // Read the page as it is now, not as it was before the copy list loaded.
  const live = doc.defaultView ? findWidgetRoot(doc) : null;
  if (!live) throw new Error('The widget reloaded during unpack');
  const stats = { truncated: false };
  const pieces = unpackWidget(live, frame.id, widgetType, {
    matchCopy: (text) => index.match(text, widgetType),
    sourceFile,
    iconExists: (name) => lucideIconByName(name) !== null,
    hasIconProp: (component) =>
      Object.hasOwn(PIECE_MANIFEST, component) &&
      PIECE_MANIFEST[component as keyof typeof PIECE_MANIFEST].props.some(
        (p) => p.name === 'icon'
      ),
    stats,
    flows: false,
    components: 'parts',
  });
  // The window sits inside the page (chrome margin), and the page fills the Frame from its corner.
  const at = live.getBoundingClientRect();
  const dx = Math.round(at.left);
  const dy = Math.round(at.top);
  return {
    pieces: pieces.map((p) =>
      p.parentId === null ? { ...p, x: p.x + dx, y: p.y + dy } : p
    ),
    truncated: stats.truncated,
  };
}
