import type { SketchFrame, SketchPiece } from '@/types/sketch';
import { loadCopyIndex } from '@/utils/copyIndex';
import { unpackWidget, type UnpackOptions } from '@/utils/unpackWidget';
import { capturePictures } from '@/utils/unpackPicture';
import { widgetSourceFile } from '@/utils/widgetSourceFile';
import { PIECE_MANIFEST } from '@/config/pieceManifest';
import { lucideIconByName } from './pieceHelpers';
import { CLICKS_DONE_ATTR } from './workingWidget/pageClicks';
import { foldWrappers } from './frameLayers';

const MAX_PIECES = 800;
const LAYER_SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'LINK']);

/** The element to Unpack inside a working widget's page: a view that fills the page, else the widget window. */
export const findWidgetRoot = (doc: Document): HTMLElement | null =>
  doc.querySelector<HTMLElement>(
    '[data-playground-widget-root] > [data-playground-page]'
  ) ??
  doc.querySelector<HTMLElement>(
    '[data-playground-widget-root] [data-draggable-window]'
  ) ??
  doc.querySelector<HTMLElement>('[data-draggable-window]');

/** The iframe document of a working widget Frame on the canvas. */
export const frameWidgetDocument = (frameId: string): Document | null =>
  document.querySelector<HTMLIFrameElement>(
    `[data-frame-body="${CSS.escape(frameId)}"] iframe`
  )?.contentDocument ?? null;

/** Everything the Frame shows, bottom to top: the widget root plus what sits over it (toolbar, settings, dialogs). */
export const findUnpackLayers = (
  doc: Document,
  root: HTMLElement
): HTMLElement[] => {
  const host =
    root.closest<HTMLElement>('[data-playground-widget-root]') ?? root;
  const layers: HTMLElement[] = [];
  const view = doc.defaultView;
  const add = (el: HTMLElement) => {
    if (LAYER_SKIP.has(el.tagName.toUpperCase())) return;
    // Toasts are passing notices, not part of the screen.
    if (el.hasAttribute('data-toast-stack')) return;
    // A layer still fading in is not on screen yet.
    if (view && parseFloat(view.getComputedStyle(el).opacity) === 0) return;
    const r = el.getBoundingClientRect();
    // A zero-size holder contributes its children.
    if (r.width === 0 || r.height === 0) {
      for (const c of Array.from(el.children)) add(c as HTMLElement);
      return;
    }
    if (r.width <= 1 && r.height <= 1) return;
    layers.push(el);
  };
  const visit = (el: Element) => {
    // The page is the Frame's iframe, so `instanceof HTMLElement` from this window would miss every child.
    for (const child of Array.from(el.children)) {
      const c = child as HTMLElement;
      if (c === host) layers.push(root);
      else if (c.contains(host)) visit(c);
      else add(c);
    }
  };
  visit(doc.body);
  return layers;
};

/** A View's sample screen loads lazily; the widget itself needs no wait. */
export const sceneReady = (doc: Document): boolean => {
  const host = doc.querySelector('[data-playground-widget-root]');
  const view = host?.getAttribute('data-playground-view');
  // A Frame's saved clicks finish before its page is read.
  if (
    host?.hasAttribute('data-playground-clicks') &&
    doc
      .querySelector(`[${CLICKS_DONE_ATTR}]`)
      ?.getAttribute(CLICKS_DONE_ATTR) !== ''
  )
    return false;
  return (
    !host ||
    !view ||
    view === 'widget' ||
    !!host.querySelector('[data-playground-scene-ready]')
  );
};

/** A layer that read as one plain box with nothing in it. */
const isBlank = (pieces: SketchPiece[]): boolean =>
  pieces.length === 0 ||
  (pieces.length === 1 &&
    pieces[0].kind === 'box' &&
    Object.keys(pieces[0].style ?? {}).length === 0);

/** Ends the page's motion so Unpack reads each part at rest: transitions jump to their end, looping animations stop. */
export const settleMotion = (doc: Document): void => {
  if (typeof doc.getAnimations !== 'function') return;
  for (const a of doc.getAnimations()) {
    try {
      const end = a.effect?.getComputedTiming().endTime;
      if (typeof end === 'number' && Number.isFinite(end)) a.finish();
      else a.cancel();
    } catch {
      a.cancel();
    }
  }
};

/** Reads a working widget's page into Pieces for the same Frame, placed exactly where the page draws them (S3). */
export async function unpackFrame(
  frame: SketchFrame,
  doc: Document
): Promise<{ pieces: SketchPiece[]; truncated: boolean }> {
  if (frame.content.kind !== 'widget') {
    throw new Error('Only a working widget can be unpacked');
  }
  if (!findWidgetRoot(doc) || !sceneReady(doc))
    throw new Error('The widget has not finished loading');
  const { widgetType } = frame.content;
  settleMotion(doc);
  const early = findWidgetRoot(doc);
  const [index, sourceFile, pictures] = await Promise.all([
    loadCopyIndex(),
    widgetSourceFile(widgetType).catch(() => undefined),
    early
      ? capturePictures(findUnpackLayers(doc, early)).catch(
          () => new Map<Element, string>()
        )
      : new Map<Element, string>(),
  ]);
  // Read the page as it is now, not as it was before the copy list loaded.
  const live = doc.defaultView ? findWidgetRoot(doc) : null;
  if (!live) throw new Error('The widget reloaded during unpack');
  // The page kept running while the copy list loaded.
  settleMotion(doc);
  const stats = { truncated: false };
  const options: UnpackOptions = {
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
    pictures,
  };
  const out: SketchPiece[] = [];
  let order = 0;
  for (const layer of findUnpackLayers(doc, live)) {
    const left = MAX_PIECES - out.length;
    if (left <= 0) {
      stats.truncated = true;
      break;
    }
    const pieces = unpackWidget(layer, frame.id, widgetType, {
      ...options,
      maxPieces: left,
    });
    if (layer !== live && isBlank(pieces)) continue;
    // Each layer reads from its own corner, and the page fills the Frame from its corner.
    const at = layer.getBoundingClientRect();
    const dx = Math.round(at.left * 100) / 100;
    const dy = Math.round(at.top * 100) / 100;
    let top = 0;
    for (const p of pieces) {
      if (p.parentId !== null) out.push(p);
      else {
        out.push({
          ...p,
          x: Math.round((p.x + dx) * 100) / 100,
          y: Math.round((p.y + dy) * 100) / 100,
          order: order + p.order,
        });
        top = Math.max(top, p.order + 1);
      }
    }
    order += top;
  }
  return { pieces: foldWrappers(out, frame), truncated: stats.truncated };
}
