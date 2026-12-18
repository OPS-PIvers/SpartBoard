import DOMPurify from 'dompurify';

export type EditableKind = 'text' | 'image' | 'ink' | 'group' | 'shape';

export interface EditableObjectInfo {
  id: string;
  kind: EditableKind;
}

const EDIT_ID_ATTR = 'data-edit-id';

const stripXmlProlog = (svg: string): string =>
  svg.replace(/^\s*<\?xml[^>]*\?>\s*/i, '');

const SAFE_STYLE_PROPS = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'color',
  'stop-color',
  'stop-opacity',
  'font',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'font-stretch',
  'text-anchor',
  'text-decoration',
  'dominant-baseline',
  'alignment-baseline',
  'baseline-shift',
  'letter-spacing',
  'word-spacing',
  'line-height',
  'white-space',
  'writing-mode',
  'direction',
  'display',
  'visibility',
  'overflow',
  'clip-rule',
  'clip-path',
  'mask',
  'filter',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'paint-order',
  'vector-effect',
  'shape-rendering',
  'text-rendering',
  'image-rendering',
  'color-interpolation',
  'color-interpolation-filters',
  'flood-color',
  'flood-opacity',
  'lighting-color',
  'mix-blend-mode',
  'isolation',
  'transform',
  'transform-origin',
  'transform-box',
]);

const hasOutsideUrl = (value: string): boolean =>
  value.includes('\\') ||
  /url\(\s*(?![\s'"]*#)/i.test(value) ||
  /image-set\(|image\(|cross-fade\(|src\(|element\(|@import|expression\s*\(|javascript:/i.test(
    value
  );

const REFERENCE_PROPS = new Set([
  'mask',
  'filter',
  'clip-path',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
]);

const IN_PAGE_REFERENCE = /^\s*(?:none|url\(\s*['"]?#[^)'"\\]*['"]?\s*\))\s*$/i;

const isSafeValue = (prop: string, value: string): boolean =>
  REFERENCE_PROPS.has(prop)
    ? IN_PAGE_REFERENCE.test(value)
    : !hasOutsideUrl(value);

const cleanStyle = (style: string): string =>
  style
    .split(';')
    .map((decl) => decl.trim())
    .filter((decl) => {
      const colon = decl.indexOf(':');
      if (colon <= 0) return false;
      const prop = decl.slice(0, colon).trim().toLowerCase();
      return (
        SAFE_STYLE_PROPS.has(prop) && isSafeValue(prop, decl.slice(colon + 1))
      );
    })
    .join(';');

const isInPageHref = (value: string): boolean => {
  const v = value.trim();
  return v.startsWith('#') || /^data:image\//i.test(v);
};

let purifier: ReturnType<typeof DOMPurify> | null = null;

const pagePurifier = (): ReturnType<typeof DOMPurify> => {
  if (purifier) return purifier;
  const instance = DOMPurify(window);
  instance.addHook('uponSanitizeAttribute', (node, data) => {
    const name = data.attrName.toLowerCase();
    if (name === 'style') {
      if (node.nodeName.toLowerCase() === 'svg') {
        data.keepAttr = false;
        return;
      }
      const cleaned = cleanStyle(data.attrValue);
      if (cleaned) data.attrValue = cleaned;
      else data.keepAttr = false;
      return;
    }
    if (name === 'href' || name === 'xlink:href') {
      if (!isInPageHref(data.attrValue)) data.keepAttr = false;
      return;
    }
    if (!isSafeValue(name, data.attrValue)) data.keepAttr = false;
  });
  purifier = instance;
  return instance;
};

export const sanitizePageSvg = (svgText: string): string =>
  pagePurifier().sanitize(stripXmlProlog(svgText), {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_ATTR: ['xml:id'],
    FORBID_TAGS: [
      'a',
      'script',
      'style',
      'foreignObject',
      'animate',
      'animateTransform',
      'animateMotion',
      'set',
    ],
  });

export const prepareEditableSvg = (svgText: string): string => {
  const clean = sanitizePageSvg(svgText);
  const doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return clean;

  const width = svg.getAttribute('width');
  const height = svg.getAttribute('height');
  if (!svg.getAttribute('viewBox') && width && height) {
    svg.setAttribute(
      'viewBox',
      `0 0 ${parseFloat(width)} ${parseFloat(height)}`
    );
  }
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  return new XMLSerializer().serializeToString(svg);
};

export const findForeground = (svg: SVGSVGElement): SVGGElement | null =>
  svg.querySelector<SVGGElement>('g.foreground') ??
  svg.querySelector<SVGGElement>('g[class~="foreground"]');

const kindOf = (el: Element): EditableKind => {
  const tag = el.tagName.toLowerCase();
  if (tag === 'text') return 'text';
  if (tag === 'image') return 'image';
  if (tag === 'path' || tag === 'line' || tag === 'polyline') return 'ink';
  if (tag === 'g') {
    const onlyInk = Array.from(el.children).every((c) =>
      ['path', 'line', 'polyline'].includes(c.tagName.toLowerCase())
    );
    return onlyInk && el.children.length > 0 ? 'ink' : 'group';
  }
  return 'shape';
};

export const ensureObjectIds = (svg: SVGSVGElement): EditableObjectInfo[] => {
  const fg = findForeground(svg);
  if (!fg) return [];
  const objects: EditableObjectInfo[] = [];
  let counter = 0;
  for (const child of Array.from(fg.children)) {
    let id = child.getAttribute(EDIT_ID_ATTR);
    if (!id) {
      id = `obj-${counter}`;
      child.setAttribute(EDIT_ID_ATTR, id);
    }
    counter += 1;
    objects.push({ id, kind: kindOf(child) });
  }
  return objects;
};

export const objectIdForTarget = (
  svg: SVGSVGElement,
  target: Element
): string | null => {
  const fg = findForeground(svg) as Element | null;
  if (!fg) return null;
  let node: Element | null = target;
  while (node) {
    const parent: Element | null = node.parentElement;
    if (parent === fg) {
      return node.getAttribute(EDIT_ID_ATTR);
    }
    node = parent;
  }
  return null;
};

export const findObjectById = (
  svg: SVGSVGElement,
  id: string
): SVGGraphicsElement | null =>
  svg.querySelector<SVGGraphicsElement>(
    `[${EDIT_ID_ATTR}="${CSS.escape(id)}"]`
  );

export const getTextLeaves = (obj: Element): Element[] => {
  const leaves: Element[] = [];
  obj.querySelectorAll('tspan').forEach((t) => {
    const hasElementChild = Array.from(t.childNodes).some(
      (n) => n.nodeType === Node.ELEMENT_NODE
    );
    if (!hasElementChild && (t.textContent ?? '').length > 0) leaves.push(t);
  });
  if (leaves.length === 0 && (obj.textContent ?? '').trim().length > 0) {
    leaves.push(obj);
  }
  return leaves;
};

export const readTextLines = (obj: Element): string =>
  getTextLeaves(obj)
    .map((l) => l.textContent ?? '')
    .join('\n');

const stripLengthHints = (leaf: Element, root: Element): void => {
  let node: Element | null = leaf;
  while (node) {
    node.removeAttribute('textLength');
    node.removeAttribute('lengthAdjust');
    if (node === root) break;
    node = node.parentElement;
  }
};

export const writeTextLines = (obj: Element, value: string): void => {
  const leaves = getTextLeaves(obj);
  const lines = value.split('\n');
  if (leaves.length === 0) {
    obj.textContent = value;
    return;
  }
  leaves.forEach((leaf, i) => {
    const next =
      i < leaves.length - 1 ? (lines[i] ?? '') : lines.slice(i).join(' ');
    if (next !== leaf.textContent) {
      leaf.textContent = next;
      stripLengthHints(leaf, obj);
    }
  });
};

const EDIT_OVERLAY_ATTR = 'data-edit-overlay';
const ORIG_TRANSFORM_ATTR = 'data-orig-transform';

export const exportEditedSvg = (svg: SVGSVGElement): string => {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll(`[${EDIT_OVERLAY_ATTR}]`).forEach((el) => el.remove());
  clone.querySelectorAll(`[${EDIT_ID_ATTR}]`).forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (
        attr.name.startsWith('data-edit') ||
        attr.name === ORIG_TRANSFORM_ATTR
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });
  const viewBox = clone.getAttribute('viewBox');
  if (viewBox) {
    const parts = viewBox.split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      clone.setAttribute('width', String(parts[2]));
      clone.setAttribute('height', String(parts[3]));
    }
  }
  return new XMLSerializer().serializeToString(clone);
};

export { EDIT_ID_ATTR, EDIT_OVERLAY_ATTR, ORIG_TRANSFORM_ATTR };
