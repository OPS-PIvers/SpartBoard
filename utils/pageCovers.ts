export type CoverScope = 'page' | 'parent';

const covers = new Map<Element, CoverScope>();
const held = new Set<Element>();

const NEVER_BEHIND = 'script, style, link, template, [data-toast-stack]';
const MAY_BE_RAISED = '[class*="z-"], [style*="z-index"], [data-toast-stack]';
const SOME = /^(?!none$|normal$|auto$|$)/;

const holdsFixed = (s: CSSStyleDeclaration): boolean =>
  [
    s.transform,
    s.translate,
    s.scale,
    s.rotate,
    s.filter,
    s.backdropFilter,
    s.perspective,
  ].some((value) => SOME.test(value ?? '')) ||
  /layout|paint|strict|content/.test(s.contain ?? '') ||
  /transform|filter|perspective/.test(s.willChange ?? '');

const startsLayer = (s: CSSStyleDeclaration): boolean =>
  s.position === 'fixed' ||
  s.position === 'sticky' ||
  s.isolation === 'isolate' ||
  Number(s.opacity || 1) < 1 ||
  SOME.test(s.mixBlendMode ?? '') ||
  SOME.test(s.clipPath ?? '') ||
  holdsFixed(s);

interface Layer {
  el: Element;
  level: number;
}

function layersDownTo(el: Element): Layer[] {
  const layers: Layer[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) {
    const style = getComputedStyle(at);
    const z = Number.parseInt(style.zIndex, 10);
    const placed =
      (style.position !== '' && style.position !== 'static') ||
      (at.parentElement !== null &&
        /flex|grid/.test(getComputedStyle(at.parentElement).display));
    if (placed && !Number.isNaN(z)) layers.unshift({ el: at, level: z });
    else if (at === el || startsLayer(style))
      layers.unshift({ el: at, level: 0 });
  }
  return layers;
}

function paintsAbove(el: Element, coverLayers: Layer[], cover: Element) {
  const own = layersDownTo(el);
  let i = 0;
  while (
    i < own.length - 1 &&
    i < coverLayers.length - 1 &&
    own[i].el === coverLayers[i].el
  )
    i += 1;
  const gap = own[i].level - coverLayers[i].level;
  if (gap !== 0) return gap > 0;
  return (
    (cover.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  );
}

function coveredRegion(cover: Element, scope: CoverScope): Element {
  const { body } = cover.ownerDocument;
  const parent = cover.parentElement ?? body;
  if (scope === 'parent') return parent;
  let region = parent;
  while (
    region !== body &&
    region.parentElement &&
    !holdsFixed(getComputedStyle(region))
  )
    region = region.parentElement;
  return region;
}

function collectBehind(
  cover: Element,
  scope: CoverScope,
  behind: Set<Element>
): void {
  const region = coveredRegion(cover, scope);
  const layers = layersDownTo(cover);
  const raised = [
    ...covers.keys(),
    ...region.querySelectorAll(MAY_BE_RAISED),
  ].filter(
    (el) =>
      !el.contains(cover) &&
      !cover.contains(el) &&
      (el.matches(NEVER_BEHIND) || paintsAbove(el, layers, cover))
  );
  const open = [cover, ...raised];
  const visit = (parent: Element) => {
    for (const child of parent.children) {
      if (open.includes(child) || child.matches(NEVER_BEHIND)) continue;
      if (open.some((el) => child.contains(el))) visit(child);
      else behind.add(child);
    }
  };
  visit(region);
}

let watcher: MutationObserver | null = null;

function noteOutsideChanges(records: MutationRecord[]): void {
  for (const { type, target } of records)
    if (type === 'attributes' && target instanceof Element) held.delete(target);
}

export function refreshPageCovers(): void {
  if (watcher) noteOutsideChanges(watcher.takeRecords());
  const behind = new Set<Element>();
  covers.forEach((scope, cover) => {
    if (cover.isConnected) collectBehind(cover, scope, behind);
  });
  for (const el of held) {
    if (behind.has(el)) continue;
    held.delete(el);
    el.removeAttribute('inert');
  }
  for (const el of behind) {
    if (el.hasAttribute('inert')) continue;
    held.add(el);
    el.setAttribute('inert', '');
  }
  watcher?.takeRecords();
}

export function addPageCover(cover: Element, scope: CoverScope): () => void {
  covers.set(cover, scope);
  if (!watcher) {
    watcher = new MutationObserver((records) => {
      noteOutsideChanges(records);
      refreshPageCovers();
    });
    watcher.observe(cover.ownerDocument.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['inert'],
    });
  }
  refreshPageCovers();
  return () => {
    covers.delete(cover);
    refreshPageCovers();
    if (covers.size > 0) return;
    watcher?.disconnect();
    watcher = null;
  };
}

export const isPageCovered = (): boolean => covers.size > 0;
