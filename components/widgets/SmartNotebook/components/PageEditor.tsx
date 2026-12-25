import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  prepareEditableSvg,
  ensureObjectIds,
  objectIdForTarget,
  findObjectById,
  findForeground,
  exportEditedSvg,
  getTextLeaves,
  readTextLines,
  writeTextLines,
  EDIT_OVERLAY_ATTR,
  ORIG_TRANSFORM_ATTR,
  EditableObjectInfo,
} from '@/utils/notebookSvgEdit';
import {
  OBJECT_CLIPBOARD_MIME,
  PEN_COLORS,
  PEN_WIDTHS,
  createObjectClipboard,
  isShapeTool,
  type ClipboardEntry,
  type ObjectClipboard,
  type Tool,
} from './pageEditorTypes';
import { tourTypeAttr } from '@/config/tourAnchors';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  NotebookZoom,
  useNotebookZoom,
  useNotebookZoomGestures,
} from '../useNotebookZoom';

export interface NormalizedBox {
  xFrac: number;
  yFrac: number;
  wFrac: number;
  hFrac: number;
}

export interface LinkRequest {
  objectId: string;
  box: NormalizedBox;
}

export interface ClonedLinkInfo {
  newObjectId: string;
  targetPage: number;
  box: NormalizedBox;
}

export interface PageEditorImperativeApi {
  reorder: (direction: 'forward' | 'backward' | 'front' | 'back') => void;
  setBackground: (background: PageBackgroundChange) => void;
}

export type PageBackgroundChange =
  | { kind: 'color'; color: string }
  | { kind: 'pattern'; pattern: 'lines' | 'grid' | 'dots'; color: string }
  | { kind: 'image'; dataUrl: string };

interface PageEditorProps {
  svg: string;
  objectClipboard?: ObjectClipboard;
  className?: string;
  tool?: Tool;
  penColor?: string;
  penWidth?: number;
  textSize?: number;
  eraserSize?: number;
  linkedObjectTargets?: Record<string, number>;
  onSelectionChange?: (selection: EditableObjectInfo[]) => void;
  onChange?: (svg: string) => void;
  onRequestLink?: (request: LinkRequest) => void;
  onFollowLink?: (targetPage: number) => void;
  onClonedLinks?: (clones: ClonedLinkInfo[]) => void;
  imperativeApiRef?: React.MutableRefObject<PageEditorImperativeApi | null>;
  zoom?: NotebookZoom;
}

type Corner = 'nw' | 'ne' | 'sw' | 'se';
const CORNER_SET = new Set<string>(['nw', 'ne', 'sw', 'se']);

interface DragState {
  mode: 'move' | 'resize' | 'marquee' | 'rotate';
  startX: number;
  startY: number;
  moved: boolean;
  items?: { id: string; m0: DOMMatrix }[];
  id?: string;
  m0?: DOMMatrix;
  anchor?: { x: number; y: number };
  startCorner?: { x: number; y: number };
  startUser?: { x: number; y: number };
  baseSelection?: string[];
  pivot?: { x: number; y: number };
  startAngleDeg?: number;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const boxesIntersect = (a: Box, b: Box): boolean =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

const isEditableTarget = (t: EventTarget | null): boolean => {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const DRAG_THRESHOLD_PX = 3;
const HANDLE_PX = 10;
const MIN_SCALE = 0.05;
const EDIT_MATRIX_ATTR = 'data-edit-matrix';
const HANDLE_ATTR = 'data-edit-handle';
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];

const matrixString = (m: DOMMatrix): string =>
  `${m.a},${m.b},${m.c},${m.d},${m.e},${m.f}`;

const readEditMatrix = (obj: Element): DOMMatrix => {
  const raw = obj.getAttribute(EDIT_MATRIX_ATTR);
  if (!raw) return new DOMMatrix();
  const n = raw.split(',').map(Number);
  return n.length === 6 && n.every((v) => Number.isFinite(v))
    ? new DOMMatrix(n)
    : new DOMMatrix();
};

const applyEditMatrix = (obj: Element, m: DOMMatrix): void => {
  if (obj.getAttribute(ORIG_TRANSFORM_ATTR) === null) {
    obj.setAttribute(ORIG_TRANSFORM_ATTR, obj.getAttribute('transform') ?? '');
  }
  const orig = obj.getAttribute(ORIG_TRANSFORM_ATTR) ?? '';
  obj.setAttribute(EDIT_MATRIX_ATTR, matrixString(m));
  obj.setAttribute('transform', `matrix(${matrixString(m)}) ${orig}`.trim());
};

const HIT_TOLERANCE_PX = 8;

const objectNearClient = (
  svgEl: SVGSVGElement,
  cx: number,
  cy: number
): string | null => {
  const fg = findForeground(svgEl);
  if (!fg) return null;
  const t = HIT_TOLERANCE_PX;
  let best: string | null = null;
  let bestDist = Infinity;
  for (const child of Array.from(fg.children)) {
    const id = child.getAttribute('data-edit-id');
    if (!id) continue;
    const r = child.getBoundingClientRect();
    if (
      cx < r.left - t ||
      cx > r.right + t ||
      cy < r.top - t ||
      cy > r.bottom + t
    )
      continue;
    const dx = Math.max(r.left - cx, 0, cx - r.right);
    const dy = Math.max(r.top - cy, 0, cy - r.bottom);
    const dist = Math.hypot(dx, dy);
    if (dist <= bestDist) {
      bestDist = dist;
      best = id;
    }
  }
  return best;
};

const makeSelectionRect = (): SVGRectElement => {
  const r = document.createElementNS(SVG_NS, 'rect');
  r.setAttribute('fill', 'rgba(99,102,241,0.12)');
  r.setAttribute('stroke', '#6366f1');
  r.setAttribute('stroke-width', '2');
  r.setAttribute('vector-effect', 'non-scaling-stroke');
  r.setAttribute('pointer-events', 'none');
  r.setAttribute(EDIT_OVERLAY_ATTR, '1');
  return r;
};

const transformedBox = (svgEl: SVGSVGElement, obj: SVGGraphicsElement): Box => {
  const b = obj.getBBox();
  const rootCtm = svgEl.getScreenCTM();
  const objCtm = obj.getScreenCTM();
  const ctm =
    rootCtm && objCtm ? rootCtm.inverse().multiply(objCtm) : obj.getCTM();
  const pts = [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x, b.y + b.height],
    [b.x + b.width, b.y + b.height],
  ];
  const mapped = pts.map(([x, y]) =>
    ctm
      ? { x: ctm.a * x + ctm.c * y + ctm.e, y: ctm.b * x + ctm.d * y + ctm.f }
      : { x, y }
  );
  const xs = mapped.map((p) => p.x);
  const ys = mapped.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
};

export const PageEditor: React.FC<PageEditorProps> = ({
  svg,
  objectClipboard,
  className,
  tool = 'select',
  penColor = PEN_COLORS[0],
  penWidth = PEN_WIDTHS[1],
  textSize = 36,
  eraserSize = 24,
  linkedObjectTargets,
  onSelectionChange,
  onChange,
  onRequestLink,
  onFollowLink,
  onClonedLinks,
  imperativeApiRef,
  zoom: zoomProp,
}) => {
  const localZoom = useNotebookZoom('page-editor');
  const zoom = zoomProp ?? localZoom;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engagedRef = useRef(false);
  const svgHostRef = useRef<HTMLDivElement>(null);
  const zoomPanRef = useRef<{ x: number; y: number } | null>(null);
  const spaceDownRef = useRef(false);
  const [panning, setPanning] = useState(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const selGroupRef = useRef<SVGGElement | null>(null);
  const marqueeRef = useRef<SVGRectElement | null>(null);
  const handlesRef = useRef<Map<Corner, SVGRectElement>>(new Map());
  const rotateHandleRef = useRef<{
    group: SVGGElement;
    stem: SVGLineElement;
    dot: SVGCircleElement;
  } | null>(null);
  const linkHandleRef = useRef<{
    group: SVGGElement;
    bg: SVGCircleElement;
    icon: SVGPathElement;
  } | null>(null);
  const followHandleRef = useRef<{
    group: SVGGElement;
    bg: SVGCircleElement;
    icon: SVGPathElement;
  } | null>(null);
  const onRequestLinkRef = useRef(onRequestLink);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onRequestLinkRef.current = onRequestLink;

  const onFollowLinkRef = useRef(onFollowLink);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onFollowLinkRef.current = onFollowLink;

  const linkedObjectTargetsRef = useRef(linkedObjectTargets);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  linkedObjectTargetsRef.current = linkedObjectTargets;

  const onClonedLinksRef = useRef(onClonedLinks);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onClonedLinksRef.current = onClonedLinks;
  const objectsRef = useRef<EditableObjectInfo[]>([]);
  const dragRef = useRef<DragState | null>(null);
  const strokeRef = useRef<{ path: SVGPathElement; d: string } | null>(null);
  const erasedRef = useRef(false);
  const shapeRef = useRef<{
    tool: 'rect' | 'circle' | 'line' | 'arrow';
    wrapper: SVGGElement;
    shape: SVGElement;
    arrowhead?: SVGPolygonElement;
    startX: number;
    startY: number;
  } | null>(null);
  const lastEmittedSvgRef = useRef<string | null>(null);
  const initialSvgRef = useRef<string | null>(null);
  const MAX_UNDO_DEPTH = 50;
  const LARGE_ENTRY_BYTES = 500_000;
  const LARGE_ENTRY_UNDO_DEPTH = 5;
  const pastSvgStackRef = useRef<string[]>([]);
  const futureSvgStackRef = useRef<string[]>([]);
  const [ownClipboard] = useState(createObjectClipboard);
  const clipboard = objectClipboard ?? ownClipboard;
  const copyKeyPendingRef = useRef(false);
  const lastEditingCloseAtRef = useRef<number>(0);

  const onSelRef = useRef(onSelectionChange);
  const onChangeRef = useRef(onChange);
  // Assign in the render body so handlers always read the latest callbacks.
  // CLAUDE.md: "Assign refs directly in the render body — no effect needed."
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onSelRef.current = onSelectionChange;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onChangeRef.current = onChange;

  const toolRef = useRef(tool);
  const penColorRef = useRef(penColor);
  const penWidthRef = useRef(penWidth);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  toolRef.current = tool;

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  penColorRef.current = penColor;

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  penWidthRef.current = penWidth;

  const textSizeRef = useRef(textSize);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  textSizeRef.current = textSize;
  const eraserSizeRef = useRef(eraserSize);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  eraserSizeRef.current = eraserSize;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<{
    id: string;
    left: number;
    top: number;
    width: number;
    height: number;
    value: string;
    initialValue: string;
    isPlaceholder: boolean;
  } | null>(null);

  const cancellingRef = useRef(false);
  // eslint-disable-next-line react-hooks/refs -- cancel flag cleared whenever an editor is open
  if (editing) cancellingRef.current = false;

  const [prevTool, setPrevTool] = useState(tool);
  if (tool !== prevTool) {
    setPrevTool(tool);
    if (tool !== 'select' && selectedIds.length > 0) {
      setSelectedIds([]);
    }
  }

  const renderSelection = useCallback((ids: string[]) => {
    const svgEl = svgRef.current;
    const group = selGroupRef.current;
    if (!svgEl || !group) return;

    while (group.childElementCount > ids.length)
      group.lastElementChild?.remove();
    while (group.childElementCount < ids.length)
      group.appendChild(makeSelectionRect());

    ids.forEach((id, i) => {
      const rect = group.children[i] as SVGRectElement;
      const obj = findObjectById(svgEl, id);
      if (!obj) {
        rect.style.display = 'none';
        return;
      }
      const box = transformedBox(svgEl, obj);
      rect.setAttribute('x', String(box.minX));
      rect.setAttribute('y', String(box.minY));
      rect.setAttribute('width', String(box.maxX - box.minX));
      rect.setAttribute('height', String(box.maxY - box.minY));
      rect.style.display = '';
    });

    const only = ids.length === 1 ? findObjectById(svgEl, ids[0]) : null;
    if (!only) {
      handlesRef.current.forEach((h) => (h.style.display = 'none'));
      if (rotateHandleRef.current) {
        rotateHandleRef.current.group.style.display = 'none';
      }
      if (linkHandleRef.current) {
        linkHandleRef.current.group.style.display = 'none';
      }
      if (followHandleRef.current) {
        followHandleRef.current.group.style.display = 'none';
      }
      return;
    }
    const onlyLinkedTarget = linkedObjectTargetsRef.current?.[ids[0]];
    const isLinked = onlyLinkedTarget !== undefined;
    const box = transformedBox(svgEl, only);
    const inv = svgEl.getScreenCTM()?.inverse();
    const hs = HANDLE_PX * (inv ? Math.abs(inv.a) : 1);
    const at: Record<Corner, [number, number]> = {
      nw: [box.minX, box.minY],
      ne: [box.maxX, box.minY],
      sw: [box.minX, box.maxY],
      se: [box.maxX, box.maxY],
    };
    handlesRef.current.forEach((h, corner) => {
      const [cx, cy] = at[corner];
      h.setAttribute('x', String(cx - hs / 2));
      h.setAttribute('y', String(cy - hs / 2));
      h.setAttribute('width', String(hs));
      h.setAttribute('height', String(hs));
      h.style.display = '';
    });

    if (rotateHandleRef.current) {
      const { group, stem: rStem, dot: rDot } = rotateHandleRef.current;
      const midX = (box.minX + box.maxX) / 2;
      const stemBottom = box.minY;
      const stemTop = box.minY - hs * 2.25;
      rStem.setAttribute('x1', String(midX));
      rStem.setAttribute('y1', String(stemBottom));
      rStem.setAttribute('x2', String(midX));
      rStem.setAttribute('y2', String(stemTop));
      rDot.setAttribute('cx', String(midX));
      rDot.setAttribute('cy', String(stemTop));
      rDot.setAttribute('r', String(hs / 2));
      group.style.display = '';
    }

    const fabRadius = hs * 0.95;
    const layoutFab = (
      handle: {
        group: SVGGElement;
        bg: SVGCircleElement;
        icon: SVGPathElement;
      },
      cx: number,
      cy: number
    ) => {
      const { group, bg, icon } = handle;
      bg.setAttribute('cx', String(cx));
      bg.setAttribute('cy', String(cy));
      bg.setAttribute('r', String(fabRadius));
      const iconScale = (fabRadius * 1.3) / 24;
      icon.setAttribute(
        'transform',
        `translate(${cx - 12 * iconScale} ${cy - 12 * iconScale}) scale(${iconScale})`
      );
      group.style.display = '';
    };
    if (linkHandleRef.current) {
      const linkCx = box.maxX + fabRadius * 1.1;
      const linkCy = box.minY - fabRadius * 1.1;
      layoutFab(linkHandleRef.current, linkCx, linkCy);
    }
    if (followHandleRef.current) {
      if (isLinked) {
        const followCx = box.maxX + fabRadius * 3.4;
        const followCy = box.minY - fabRadius * 1.1;
        layoutFab(followHandleRef.current, followCx, followCy);
      } else {
        followHandleRef.current.group.style.display = 'none';
      }
    }
  }, []);

  const emitChange = useCallback(() => {
    if (!svgRef.current) return;
    const serialized = exportEditedSvg(svgRef.current);
    const previousBaseline = lastEmittedSvgRef.current ?? initialSvgRef.current;
    if (previousBaseline !== null && previousBaseline !== serialized) {
      pastSvgStackRef.current.push(previousBaseline);
      const cap =
        previousBaseline.length > LARGE_ENTRY_BYTES
          ? LARGE_ENTRY_UNDO_DEPTH
          : MAX_UNDO_DEPTH;
      while (pastSvgStackRef.current.length > cap) {
        pastSvgStackRef.current.shift();
      }
      futureSvgStackRef.current = [];
    }
    lastEmittedSvgRef.current = serialized;
    onChangeRef.current?.(serialized);
  }, []);

  const rebuildEditorDomRef = useRef<((svgString: string) => void) | null>(
    null
  );
  const undo = useCallback(() => {
    if (pastSvgStackRef.current.length === 0) return;
    const prev = pastSvgStackRef.current.pop();
    if (prev === undefined) return;
    if (lastEmittedSvgRef.current !== null) {
      futureSvgStackRef.current.push(lastEmittedSvgRef.current);
    }
    rebuildEditorDomRef.current?.(prev);
    lastEmittedSvgRef.current = prev;
    setSelectedIds([]);
    setEditing(null);
    onChangeRef.current?.(prev);
  }, []);

  const redo = useCallback(() => {
    if (futureSvgStackRef.current.length === 0) return;
    const next = futureSvgStackRef.current.pop();
    if (next === undefined) return;
    if (lastEmittedSvgRef.current !== null) {
      pastSvgStackRef.current.push(lastEmittedSvgRef.current);
    }
    rebuildEditorDomRef.current?.(next);
    lastEmittedSvgRef.current = next;
    setSelectedIds([]);
    setEditing(null);
    onChangeRef.current?.(next);
  }, []);

  const rebuildEditorDom = useCallback((svgString: string) => {
    const container = svgHostRef.current;
    if (!container) return;
    container.innerHTML = prepareEditableSvg(svgString);
    const el = container.querySelector('svg');
    svgRef.current = el;
    handlesRef.current = new Map();
    rotateHandleRef.current = null;
    linkHandleRef.current = null;
    followHandleRef.current = null;
    dragRef.current = null;
    strokeRef.current = null;
    shapeRef.current = null;
    if (!el) {
      selGroupRef.current = null;
      marqueeRef.current = null;
      objectsRef.current = [];
      return;
    }
    objectsRef.current = ensureObjectIds(el);

    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute(EDIT_OVERLAY_ATTR, '1');
    el.appendChild(group);
    selGroupRef.current = group;

    const cursorFor: Record<Corner, string> = {
      nw: 'nwse-resize',
      ne: 'nesw-resize',
      sw: 'nesw-resize',
      se: 'nwse-resize',
    };
    for (const corner of CORNERS) {
      const h = document.createElementNS(SVG_NS, 'rect');
      h.setAttribute('fill', '#ffffff');
      h.setAttribute('stroke', '#6366f1');
      h.setAttribute('stroke-width', '1.5');
      h.setAttribute('vector-effect', 'non-scaling-stroke');
      h.setAttribute('rx', '1');
      h.setAttribute(EDIT_OVERLAY_ATTR, '1');
      h.setAttribute(HANDLE_ATTR, corner);
      h.style.cursor = cursorFor[corner];
      h.style.display = 'none';
      el.appendChild(h);
      handlesRef.current.set(corner, h);
    }

    const rotateGroup = document.createElementNS(SVG_NS, 'g');
    rotateGroup.setAttribute(EDIT_OVERLAY_ATTR, '1');
    rotateGroup.setAttribute(HANDLE_ATTR, 'rotate');
    rotateGroup.style.cursor = 'grab';
    rotateGroup.style.display = 'none';
    const stem = document.createElementNS(SVG_NS, 'line');
    stem.setAttribute('stroke', '#6366f1');
    stem.setAttribute('stroke-width', '1.5');
    stem.setAttribute('vector-effect', 'non-scaling-stroke');
    stem.setAttribute('pointer-events', 'stroke');
    rotateGroup.appendChild(stem);
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('fill', '#ffffff');
    dot.setAttribute('stroke', '#6366f1');
    dot.setAttribute('stroke-width', '1.5');
    dot.setAttribute('vector-effect', 'non-scaling-stroke');
    rotateGroup.appendChild(dot);
    el.appendChild(rotateGroup);
    rotateHandleRef.current = { group: rotateGroup, stem, dot };

    const linkGroup = document.createElementNS(SVG_NS, 'g');
    linkGroup.setAttribute(EDIT_OVERLAY_ATTR, '1');
    linkGroup.setAttribute(HANDLE_ATTR, 'link');
    for (const [attr, value] of Object.entries(
      tourTypeAttr('smart-notebook.object-link', 'smartNotebook')
    ))
      linkGroup.setAttribute(attr, value);
    linkGroup.style.cursor = 'pointer';
    linkGroup.style.display = 'none';
    const linkBg = document.createElementNS(SVG_NS, 'circle');
    linkBg.setAttribute('fill', '#6366f1');
    linkBg.setAttribute('stroke', '#ffffff');
    linkBg.setAttribute('stroke-width', '1.5');
    linkBg.setAttribute('vector-effect', 'non-scaling-stroke');
    linkGroup.appendChild(linkBg);
    const linkIcon = document.createElementNS(SVG_NS, 'path');
    linkIcon.setAttribute(
      'd',
      'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'
    );
    linkIcon.setAttribute('fill', 'none');
    linkIcon.setAttribute('stroke', '#ffffff');
    linkIcon.setAttribute('stroke-width', '2');
    linkIcon.setAttribute('stroke-linecap', 'round');
    linkIcon.setAttribute('stroke-linejoin', 'round');
    linkIcon.setAttribute('vector-effect', 'non-scaling-stroke');
    linkIcon.setAttribute('pointer-events', 'none');
    linkGroup.appendChild(linkIcon);
    el.appendChild(linkGroup);
    linkHandleRef.current = { group: linkGroup, bg: linkBg, icon: linkIcon };

    const followGroup = document.createElementNS(SVG_NS, 'g');
    followGroup.setAttribute(EDIT_OVERLAY_ATTR, '1');
    followGroup.setAttribute(HANDLE_ATTR, 'follow-link');
    followGroup.style.cursor = 'pointer';
    followGroup.style.display = 'none';
    const followBg = document.createElementNS(SVG_NS, 'circle');
    followBg.setAttribute('fill', '#10b981');
    followBg.setAttribute('stroke', '#ffffff');
    followBg.setAttribute('stroke-width', '1.5');
    followBg.setAttribute('vector-effect', 'non-scaling-stroke');
    followGroup.appendChild(followBg);
    const followIcon = document.createElementNS(SVG_NS, 'path');
    followIcon.setAttribute('d', 'M5 12h14M13 5l7 7-7 7');
    followIcon.setAttribute('fill', 'none');
    followIcon.setAttribute('stroke', '#ffffff');
    followIcon.setAttribute('stroke-width', '2.5');
    followIcon.setAttribute('stroke-linecap', 'round');
    followIcon.setAttribute('stroke-linejoin', 'round');
    followIcon.setAttribute('vector-effect', 'non-scaling-stroke');
    followIcon.setAttribute('pointer-events', 'none');
    followGroup.appendChild(followIcon);
    el.appendChild(followGroup);
    followHandleRef.current = {
      group: followGroup,
      bg: followBg,
      icon: followIcon,
    };

    const marquee = document.createElementNS(SVG_NS, 'rect');
    marquee.setAttribute('fill', 'rgba(99,102,241,0.10)');
    marquee.setAttribute('stroke', '#6366f1');
    marquee.setAttribute('stroke-width', '1');
    marquee.setAttribute('stroke-dasharray', '4 3');
    marquee.setAttribute('vector-effect', 'non-scaling-stroke');
    marquee.setAttribute('pointer-events', 'none');
    marquee.setAttribute(EDIT_OVERLAY_ATTR, '1');
    marquee.style.display = 'none';
    el.appendChild(marquee);
    marqueeRef.current = marquee;
  }, []);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  rebuildEditorDomRef.current = rebuildEditorDom;

  useEffect(() => {
    rebuildEditorDom(svg);
    initialSvgRef.current = svg;
    pastSvgStackRef.current = [];
    futureSvgStackRef.current = [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    renderSelection(selectedIds);
    const infos = selectedIds
      .map((id) => objectsRef.current.find((o) => o.id === id))
      .filter((o): o is EditableObjectInfo => Boolean(o));
    onSelRef.current?.(infos);
    // linkedObjectTargets is read via ref inside renderSelection, but the
    // FAB layout depends on whether the current selection is linked. Re-run
    // selection rendering when the link map for the active page changes
    // (e.g. teacher just added or removed a link) so the arrow FAB appears
    // or disappears without needing to re-select the object.
  }, [selectedIds, renderSelection, linkedObjectTargets]);

  const normalizedBoxFor = useCallback(
    (svgEl: SVGSVGElement, obj: SVGGraphicsElement): NormalizedBox | null => {
      const vb = svgEl.viewBox.baseVal;
      if (!vb || vb.width <= 0 || vb.height <= 0) return null;
      const box = transformedBox(svgEl, obj);
      return {
        xFrac: box.minX / vb.width,
        yFrac: box.minY / vb.height,
        wFrac: (box.maxX - box.minX) / vb.width,
        hFrac: (box.maxY - box.minY) / vb.height,
      };
    },
    []
  );

  const duplicateSelected = useCallback(() => {
    const svgEl = svgRef.current;
    if (!svgEl || selectedIds.length === 0) return;
    const newIds: string[] = [];
    const newLinks: ClonedLinkInfo[] = [];
    const linkMap = linkedObjectTargetsRef.current ?? {};
    for (const id of selectedIds) {
      const obj = findObjectById(svgEl, id);
      const fg = obj?.parentElement;
      if (!obj || !fg) continue;
      const clone = obj.cloneNode(true) as SVGGraphicsElement;
      const newId = `obj-dup-${crypto.randomUUID()}`;
      clone.setAttribute('data-edit-id', newId);
      clone.setAttribute(
        ORIG_TRANSFORM_ATTR,
        clone.getAttribute('transform') ?? ''
      );
      clone.removeAttribute(EDIT_MATRIX_ATTR);
      fg.appendChild(clone);
      applyEditMatrix(clone, new DOMMatrix().translateSelf(20, 20));
      newIds.push(newId);
      const targetPage = linkMap[id];
      if (targetPage !== undefined) {
        const box = normalizedBoxFor(svgEl, clone);
        if (box) {
          newLinks.push({ newObjectId: newId, targetPage, box });
        }
      }
    }
    if (newIds.length === 0) return;
    objectsRef.current = ensureObjectIds(svgEl);
    setSelectedIds(newIds);
    emitChange();
    if (newLinks.length > 0) onClonedLinksRef.current?.(newLinks);
  }, [selectedIds, emitChange, normalizedBoxFor]);

  const copySelected = useCallback(() => {
    const svgEl = svgRef.current;
    if (!svgEl || selectedIds.length === 0) return;
    const linkMap = linkedObjectTargetsRef.current ?? {};
    const entries: ClipboardEntry[] = [];
    for (const id of selectedIds) {
      const obj = findObjectById(svgEl, id);
      if (!obj) continue;
      entries.push({
        svg: obj.outerHTML,
        targetPage: linkMap[id] ?? null,
      });
    }
    if (entries.length === 0) return;
    clipboard.copy(entries);
    copyKeyPendingRef.current = true;
  }, [selectedIds, clipboard]);

  const insertNewObject = useCallback(
    (innerEl: SVGElement): string | null => {
      const svgEl = svgRef.current;
      if (!svgEl) return null;
      const fg = findForeground(svgEl);
      if (!fg) return null;
      const wrapper = document.createElementNS(SVG_NS, 'g');
      const newId = `obj-paste-${crypto.randomUUID()}`;
      wrapper.setAttribute('data-edit-id', newId);
      wrapper.setAttribute(ORIG_TRANSFORM_ATTR, '');
      wrapper.appendChild(innerEl);
      fg.appendChild(wrapper);
      objectsRef.current = ensureObjectIds(svgEl);
      setSelectedIds([newId]);
      emitChange();
      return newId;
    },
    [emitChange]
  );

  const pasteImageFile = useCallback(
    (file: File) => {
      const svgEl = svgRef.current;
      if (!svgEl) return;
      const vb = svgEl.viewBox.baseVal;
      const pageW = vb && vb.width > 0 ? vb.width : 1000;
      const pageH = vb && vb.height > 0 ? vb.height : 750;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        if (typeof dataUrl !== 'string') return;
        const probe = new Image();
        probe.onload = () => {
          const nw = probe.naturalWidth || pageW * 0.4;
          const nh = probe.naturalHeight || pageH * 0.4;
          const maxW = pageW * 0.5;
          const maxH = pageH * 0.5;
          const scale = Math.min(1, maxW / nw, maxH / nh);
          const w = nw * scale;
          const h = nh * scale;
          const x = (vb?.x ?? 0) + (pageW - w) / 2;
          const y = (vb?.y ?? 0) + (pageH - h) / 2;
          const img = document.createElementNS(SVG_NS, 'image');
          img.setAttribute('href', dataUrl);
          img.setAttributeNS(
            'http://www.w3.org/1999/xlink',
            'xlink:href',
            dataUrl
          );
          img.setAttribute('x', String(x));
          img.setAttribute('y', String(y));
          img.setAttribute('width', String(w));
          img.setAttribute('height', String(h));
          img.setAttribute('preserveAspectRatio', 'xMidYMid meet');
          insertNewObject(img);
        };
        probe.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },
    [insertNewObject]
  );

  const pasteTextString = useCallback(
    (text: string) => {
      const svgEl = svgRef.current;
      if (!svgEl) return;
      const vb = svgEl.viewBox.baseVal;
      const pageW = vb && vb.width > 0 ? vb.width : 1000;
      const pageH = vb && vb.height > 0 ? vb.height : 750;
      const lines = text.split(/\r?\n/);
      const fontSize = Math.max(16, Math.round(pageH * 0.035));
      const x = (vb?.x ?? 0) + pageW / 2;
      const y = (vb?.y ?? 0) + pageH / 2 - (lines.length - 1) * fontSize * 0.6;
      const textEl = document.createElementNS(SVG_NS, 'text');
      textEl.setAttribute('x', String(x));
      textEl.setAttribute('y', String(y));
      textEl.setAttribute('font-family', 'sans-serif');
      textEl.setAttribute('font-size', String(fontSize));
      textEl.setAttribute('fill', '#111827');
      textEl.setAttribute('text-anchor', 'middle');
      lines.forEach((line, i) => {
        const tspan = document.createElementNS(SVG_NS, 'tspan');
        tspan.setAttribute('x', String(x));
        if (i > 0) tspan.setAttribute('dy', `${fontSize * 1.2}`);
        tspan.textContent = line;
        textEl.appendChild(tspan);
      });
      insertNewObject(textEl);
    },
    [insertNewObject]
  );

  const pasteFromClipboard = useCallback(() => {
    const svgEl = svgRef.current;
    if (!svgEl || clipboard.read().entries.length === 0) return;
    const fg = findForeground(svgEl);
    if (!fg) return;
    const parser = new DOMParser();
    const newIds: string[] = [];
    const newLinks: ClonedLinkInfo[] = [];
    for (const entry of clipboard.read().entries) {
      const doc = parser.parseFromString(
        `<svg xmlns="${SVG_NS}">${entry.svg}</svg>`,
        'image/svg+xml'
      );
      if (doc.querySelector('parsererror')) continue;
      const sourceEl = doc.documentElement.firstElementChild;
      if (!sourceEl) continue;
      const clone = sourceEl.cloneNode(true) as SVGGraphicsElement;
      const newId = `obj-paste-${crypto.randomUUID()}`;
      clone.setAttribute('data-edit-id', newId);
      clone.setAttribute(
        ORIG_TRANSFORM_ATTR,
        clone.getAttribute('transform') ?? ''
      );
      clone.removeAttribute(EDIT_MATRIX_ATTR);
      fg.appendChild(clone);
      applyEditMatrix(clone, new DOMMatrix().translateSelf(20, 20));
      newIds.push(newId);
      if (entry.targetPage !== null) {
        const box = normalizedBoxFor(svgEl, clone);
        if (box) {
          newLinks.push({
            newObjectId: newId,
            targetPage: entry.targetPage,
            box,
          });
        }
      }
    }
    if (newIds.length === 0) return;
    objectsRef.current = ensureObjectIds(svgEl);
    setSelectedIds(newIds);
    emitChange();
    if (newLinks.length > 0) onClonedLinksRef.current?.(newLinks);
  }, [emitChange, normalizedBoxFor, clipboard]);

  const reorderSelected = useCallback(
    (direction: 'forward' | 'backward' | 'front' | 'back') => {
      const svgEl = svgRef.current;
      if (!svgEl || selectedIds.length === 0) return;
      const fg = findForeground(svgEl);
      if (!fg) return;
      const selectedSet = new Set(selectedIds);
      const orderedSelected = Array.from(fg.children)
        .filter((c) => selectedSet.has(c.getAttribute('data-edit-id') ?? ''))
        .map((c) => c as SVGGraphicsElement);
      if (orderedSelected.length === 0) return;
      if (direction === 'front') {
        for (const obj of orderedSelected) fg.appendChild(obj);
      } else if (direction === 'back') {
        for (let i = orderedSelected.length - 1; i >= 0; i--) {
          const obj = orderedSelected[i];
          if (obj !== fg.firstChild) {
            fg.insertBefore(obj, fg.firstChild);
          }
        }
      } else if (direction === 'forward') {
        for (let i = orderedSelected.length - 1; i >= 0; i--) {
          const obj = orderedSelected[i];
          const next = obj.nextElementSibling;
          if (
            next &&
            !selectedSet.has(next.getAttribute('data-edit-id') ?? '')
          ) {
            fg.insertBefore(next, obj);
          }
        }
      } else {
        for (const obj of orderedSelected) {
          const prev = obj.previousElementSibling;
          if (
            prev &&
            !selectedSet.has(prev.getAttribute('data-edit-id') ?? '')
          ) {
            fg.insertBefore(obj, prev);
          }
        }
      }
      objectsRef.current = ensureObjectIds(svgEl);
      emitChange();
    },
    [selectedIds, emitChange]
  );

  const setBackground = useCallback(
    (change: PageBackgroundChange) => {
      const svgEl = svgRef.current;
      if (!svgEl) return;
      const vb = svgEl.viewBox.baseVal;
      const w = vb && vb.width > 0 ? vb.width : 1000;
      const h = vb && vb.height > 0 ? vb.height : 750;
      const x = vb?.x ?? 0;
      const y = vb?.y ?? 0;
      let bg = svgEl.querySelector<SVGGElement>(
        'g.background, g[class~="background"]'
      );
      if (!bg) {
        bg = document.createElementNS(SVG_NS, 'g');
        bg.setAttribute('class', 'background');
        const fg = findForeground(svgEl);
        if (fg) svgEl.insertBefore(bg, fg);
        else svgEl.appendChild(bg);
      }
      while (bg.firstChild) bg.removeChild(bg.firstChild);
      svgEl
        .querySelectorAll('defs [id^="spartboard-bg-"]')
        .forEach((n) => n.remove());

      if (change.kind === 'color') {
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', String(x));
        rect.setAttribute('y', String(y));
        rect.setAttribute('width', String(w));
        rect.setAttribute('height', String(h));
        rect.setAttribute('fill', change.color);
        bg.appendChild(rect);
      } else if (change.kind === 'pattern') {
        let defs = svgEl.querySelector('defs');
        if (!defs) {
          defs = document.createElementNS(SVG_NS, 'defs');
          svgEl.insertBefore(defs, svgEl.firstChild);
        }
        const patternId = `spartboard-bg-${crypto.randomUUID()}`;
        const pattern = document.createElementNS(SVG_NS, 'pattern');
        pattern.setAttribute('id', patternId);
        pattern.setAttribute('patternUnits', 'userSpaceOnUse');
        const cellSize = Math.max(20, Math.round(Math.min(w, h) / 30));
        pattern.setAttribute('width', String(cellSize));
        pattern.setAttribute('height', String(cellSize));
        if (change.pattern === 'lines') {
          const line = document.createElementNS(SVG_NS, 'line');
          line.setAttribute('x1', '0');
          line.setAttribute('y1', String(cellSize));
          line.setAttribute('x2', String(cellSize));
          line.setAttribute('y2', String(cellSize));
          line.setAttribute('stroke', '#94a3b8');
          line.setAttribute('stroke-width', '1');
          pattern.appendChild(line);
        } else if (change.pattern === 'grid') {
          const path = document.createElementNS(SVG_NS, 'path');
          path.setAttribute('d', `M ${cellSize} 0 L 0 0 0 ${cellSize}`);
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', '#cbd5e1');
          path.setAttribute('stroke-width', '1');
          pattern.appendChild(path);
        } else {
          const dot = document.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('cx', String(cellSize / 2));
          dot.setAttribute('cy', String(cellSize / 2));
          dot.setAttribute('r', '1.2');
          dot.setAttribute('fill', '#94a3b8');
          pattern.appendChild(dot);
        }
        defs.appendChild(pattern);
        const base = document.createElementNS(SVG_NS, 'rect');
        base.setAttribute('x', String(x));
        base.setAttribute('y', String(y));
        base.setAttribute('width', String(w));
        base.setAttribute('height', String(h));
        base.setAttribute('fill', change.color);
        bg.appendChild(base);
        const overlay = document.createElementNS(SVG_NS, 'rect');
        overlay.setAttribute('x', String(x));
        overlay.setAttribute('y', String(y));
        overlay.setAttribute('width', String(w));
        overlay.setAttribute('height', String(h));
        overlay.setAttribute('fill', `url(#${patternId})`);
        bg.appendChild(overlay);
      } else {
        const img = document.createElementNS(SVG_NS, 'image');
        img.setAttribute('href', change.dataUrl);
        img.setAttributeNS(
          'http://www.w3.org/1999/xlink',
          'xlink:href',
          change.dataUrl
        );
        img.setAttribute('x', String(x));
        img.setAttribute('y', String(y));
        img.setAttribute('width', String(w));
        img.setAttribute('height', String(h));
        img.setAttribute('preserveAspectRatio', 'xMidYMid slice');
        bg.appendChild(img);
      }
      emitChange();
    },
    [emitChange]
  );

  useEffect(() => {
    if (!imperativeApiRef) return;
    imperativeApiRef.current = {
      reorder: reorderSelected,
      setBackground,
    };
    return () => {
      if (imperativeApiRef.current) imperativeApiRef.current = null;
    };
  }, [imperativeApiRef, reorderSelected, setBackground]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing) return;
      if (!engagedRef.current) return;
      if (isEditableTarget(e.target)) return;
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key === 'z' || e.key === 'Z')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        e.stopPropagation();
        redo();
        return;
      }
      if (e.key === 'Escape') {
        setSelectedIds([]);
        return;
      }
      if (selectedIds.length === 0) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        const svgEl = svgRef.current;
        if (!svgEl) return;
        let removed = false;
        for (const id of selectedIds) {
          const obj = findObjectById(svgEl, id);
          if (obj) {
            obj.remove();
            removed = true;
          }
        }
        if (removed) {
          objectsRef.current = ensureObjectIds(svgEl);
          setSelectedIds([]);
          emitChange();
        }
      } else if ((e.metaKey || e.ctrlKey) && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        e.stopPropagation();
        duplicateSelected();
      } else if ((e.metaKey || e.ctrlKey) && (e.key === 'c' || e.key === 'C')) {
        e.stopPropagation();
        copySelected();
      } else if ((e.metaKey || e.ctrlKey) && e.key === ']') {
        e.preventDefault();
        e.stopPropagation();
        reorderSelected(e.shiftKey ? 'front' : 'forward');
      } else if ((e.metaKey || e.ctrlKey) && e.key === '[') {
        e.preventDefault();
        e.stopPropagation();
        reorderSelected(e.shiftKey ? 'back' : 'backward');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    selectedIds,
    emitChange,
    editing,
    duplicateSelected,
    copySelected,
    reorderSelected,
    undo,
    redo,
  ]);

  useEffect(() => {
    const widgetScope = (): Element | null => {
      const container = containerRef.current;
      return container?.closest('[data-widget-id]') ?? container;
    };
    const scopeAtMount = widgetScope();
    engagedRef.current =
      !!scopeAtMount && scopeAtMount.contains(document.activeElement);
    const track = (e: Event) => {
      const scope = widgetScope();
      engagedRef.current = !!scope && scope.contains(e.target as Node);
    };
    document.addEventListener('pointerdown', track, true);
    document.addEventListener('focusin', track, true);
    return () => {
      document.removeEventListener('pointerdown', track, true);
      document.removeEventListener('focusin', track, true);
    };
  }, []);

  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      if (!copyKeyPendingRef.current) return;
      copyKeyPendingRef.current = false;
      if (!e.clipboardData) return;
      const token = crypto.randomUUID();
      e.clipboardData.setData(OBJECT_CLIPBOARD_MIME, token);
      clipboard.linkToSystemCopy(token);
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onKeyUp = () => {
      copyKeyPendingRef.current = false;
    };
    window.addEventListener('copy', onCopy, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('copy', onCopy, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [clipboard]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (editing) return;
      if (!engagedRef.current) return;
      if (isEditableTarget(e.target)) return;
      const svgEl = svgRef.current;
      if (!svgEl) return;
      const dialogs = document.querySelectorAll(
        '[role="dialog"][aria-modal="true"]'
      );
      if (Array.from(dialogs).some((d) => !d.contains(svgEl))) return;
      const data = e.clipboardData;
      const { entries, systemToken } = clipboard.read();
      const copiedElsewhereSince =
        systemToken !== null &&
        data?.getData(OBJECT_CLIPBOARD_MIME) !== systemToken;
      if (entries.length > 0 && !copiedElsewhereSince) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pasteFromClipboard();
        return;
      }
      if (data) {
        for (let i = 0; i < data.items.length; i++) {
          const item = data.items[i];
          if (item.kind === 'file' && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              e.stopImmediatePropagation();
              pasteImageFile(file);
              return;
            }
          }
        }
        const text = data.getData('text/plain');
        if (text) {
          e.preventDefault();
          e.stopImmediatePropagation();
          pasteTextString(text);
          return;
        }
      }
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [editing, clipboard, pasteFromClipboard, pasteImageFile, pasteTextString]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!editing || !ta) return;
    const id = requestAnimationFrame(() => {
      ta.focus();
      const end = ta.value.length;
      ta.setSelectionRange(end, end);
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  const toUserDelta = (cdx: number, cdy: number) => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) return { ux: cdx, uy: cdy };
    const inv = ctm.inverse();
    return { ux: inv.a * cdx + inv.c * cdy, uy: inv.b * cdx + inv.d * cdy };
  };

  const toRootUser = (cx: number, cy: number): { x: number; y: number } => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) return { x: cx, y: cy };
    const inv = ctm.inverse();
    return {
      x: inv.a * cx + inv.c * cy + inv.e,
      y: inv.b * cx + inv.d * cy + inv.f,
    };
  };

  const toForegroundPoint = (cx: number, cy: number) => {
    const svgEl = svgRef.current;
    const base = svgEl ? (findForeground(svgEl) ?? svgEl) : null;
    const ctm = base?.getScreenCTM();
    if (!ctm) return { x: cx, y: cy };
    const inv = ctm.inverse();
    return {
      x: inv.a * cx + inv.c * cy + inv.e,
      y: inv.b * cx + inv.d * cy + inv.f,
    };
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (tool !== 'select') return;
    const svgEl = svgRef.current;
    const container = containerRef.current;
    if (!svgEl || !container) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const id = hit ? objectIdForTarget(svgEl, hit) : null;
    if (!id) return;
    const obj = findObjectById(svgEl, id);
    if (!obj || getTextLeaves(obj).length === 0) return;
    const c = container.getBoundingClientRect();
    const r = obj.getBoundingClientRect();
    const existing = readTextLines(obj);
    setSelectedIds([id]);
    setEditing({
      id,
      left: r.left - c.left,
      top: r.top - c.top,
      width: Math.max(r.width, 60),
      height: Math.max(r.height, 28),
      value: existing,
      initialValue: existing,
      isPlaceholder: false,
    });
  };

  const applyTextEdit = () => {
    if (cancellingRef.current) {
      cancellingRef.current = false;
      setEditing(null);
      return;
    }
    const svgEl = svgRef.current;
    if (!svgEl || !editing) return;
    const obj = findObjectById(svgEl, editing.id);
    if (obj) {
      if (editing.isPlaceholder && editing.value === editing.initialValue) {
        obj.remove();
        objectsRef.current = ensureObjectIds(svgEl);
        setSelectedIds([]);
      } else {
        writeTextLines(obj, editing.value);
        renderSelection(selectedIds);
      }
      emitChange();
    }
    lastEditingCloseAtRef.current = Date.now();
    setEditing(null);
  };

  const eraseAt = (cx: number, cy: number) => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const radius = Math.max(0, eraserSizeRef.current / 2);
    const samples: Array<[number, number]> = [[cx, cy]];
    if (radius > 0) {
      const r = radius;
      const d = r * 0.7071;
      samples.push(
        [cx + r, cy],
        [cx - r, cy],
        [cx, cy + r],
        [cx, cy - r],
        [cx + d, cy + d],
        [cx + d, cy - d],
        [cx - d, cy + d],
        [cx - d, cy - d]
      );
    }
    const hitIds = new Set<string>();
    for (const [sx, sy] of samples) {
      const target = document.elementFromPoint(sx, sy);
      if (!target) continue;
      const id = objectIdForTarget(svgEl, target);
      if (id) hitIds.add(id);
    }
    if (hitIds.size === 0) return;
    for (const id of hitIds) {
      findObjectById(svgEl, id)?.remove();
    }
    objectsRef.current = ensureObjectIds(svgEl);
    erasedRef.current = true;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoom.isZoomed && (e.button === 1 || spaceDownRef.current)) {
      e.preventDefault();
      zoomPanRef.current = { x: e.clientX, y: e.clientY };
      setPanning(true);
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }
    const svgEl = svgRef.current;
    if (!svgEl || editing) return;
    const t = toolRef.current;

    if (t === 'eraser') {
      erasedRef.current = false;
      eraseAt(e.clientX, e.clientY);
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    if (t === 'pen' || t === 'highlighter') {
      const fg = findForeground(svgEl);
      if (!fg) return;
      const p = toForegroundPoint(e.clientX, e.clientY);
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', penColorRef.current);
      path.setAttribute(
        'stroke-width',
        String(
          t === 'highlighter' ? penWidthRef.current * 3 : penWidthRef.current
        )
      );
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      if (t === 'highlighter') path.setAttribute('stroke-opacity', '0.4');
      const d = `M ${p.x} ${p.y}`;
      path.setAttribute('d', d);
      fg.appendChild(path);
      strokeRef.current = { path, d };
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    if (t === 'text') {
      if (Date.now() - lastEditingCloseAtRef.current < 250) return;
      const hitId =
        objectIdForTarget(svgEl, e.target as Element) ??
        objectNearClient(svgEl, e.clientX, e.clientY);
      if (hitId) {
        const hitObj = findObjectById(svgEl, hitId);
        if (hitObj && getTextLeaves(hitObj).length > 0) {
          const container = containerRef.current;
          if (container) {
            const c = container.getBoundingClientRect();
            const r = hitObj.getBoundingClientRect();
            const existing = readTextLines(hitObj);
            setSelectedIds([hitId]);
            setEditing({
              id: hitId,
              left: r.left - c.left,
              top: r.top - c.top,
              width: Math.max(r.width, 120),
              height: Math.max(r.height, 32),
              value: existing,
              initialValue: existing,
              isPlaceholder: false,
            });
          }
          return;
        }
      }
      const fg = findForeground(svgEl);
      if (!fg) return;
      const vb = svgEl.viewBox.baseVal;
      const pageH = vb && vb.height > 0 ? vb.height : 750;
      const p = toForegroundPoint(e.clientX, e.clientY);
      const ctm = svgEl.getScreenCTM();
      const userScale = ctm ? 1 / Math.abs(ctm.a) : pageH / 750;
      const fontSize = Math.max(8, textSizeRef.current) * userScale;
      const wrapper = document.createElementNS(SVG_NS, 'g');
      const newId = `obj-text-${crypto.randomUUID()}`;
      wrapper.setAttribute('data-edit-id', newId);
      wrapper.setAttribute(ORIG_TRANSFORM_ATTR, '');
      const textEl = document.createElementNS(SVG_NS, 'text');
      textEl.setAttribute('x', String(p.x));
      textEl.setAttribute('y', String(p.y));
      textEl.setAttribute('font-family', 'sans-serif');
      textEl.setAttribute('font-size', String(fontSize));
      textEl.setAttribute('fill', penColorRef.current);
      const placeholder = 'Text';
      textEl.textContent = placeholder;
      wrapper.appendChild(textEl);
      fg.appendChild(wrapper);
      objectsRef.current = ensureObjectIds(svgEl);
      const container = containerRef.current;
      if (container) {
        const c = container.getBoundingClientRect();
        const r = textEl.getBoundingClientRect();
        setSelectedIds([newId]);
        setEditing({
          id: newId,
          left: r.left - c.left,
          top: r.top - c.top,
          width: Math.max(r.width, 120),
          height: Math.max(r.height, 32),
          value: placeholder,
          initialValue: placeholder,
          isPlaceholder: true,
        });
      }
      emitChange();
      return;
    }

    if (isShapeTool(t)) {
      const fg = findForeground(svgEl);
      if (!fg) return;
      const p = toForegroundPoint(e.clientX, e.clientY);
      const color = penColorRef.current;
      const width = penWidthRef.current;
      const wrapper = document.createElementNS(SVG_NS, 'g');
      const newId = `obj-shape-${crypto.randomUUID()}`;
      wrapper.setAttribute('data-edit-id', newId);
      wrapper.setAttribute(ORIG_TRANSFORM_ATTR, '');
      let shape: SVGElement;
      let arrowhead: SVGPolygonElement | undefined;
      if (t === 'rect') {
        shape = document.createElementNS(SVG_NS, 'rect');
        shape.setAttribute('x', String(p.x));
        shape.setAttribute('y', String(p.y));
        shape.setAttribute('width', '0');
        shape.setAttribute('height', '0');
        shape.setAttribute('fill', 'none');
        shape.setAttribute('stroke', color);
        shape.setAttribute('stroke-width', String(width));
      } else if (t === 'circle') {
        shape = document.createElementNS(SVG_NS, 'ellipse');
        shape.setAttribute('cx', String(p.x));
        shape.setAttribute('cy', String(p.y));
        shape.setAttribute('rx', '0');
        shape.setAttribute('ry', '0');
        shape.setAttribute('fill', 'none');
        shape.setAttribute('stroke', color);
        shape.setAttribute('stroke-width', String(width));
      } else {
        shape = document.createElementNS(SVG_NS, 'line');
        shape.setAttribute('x1', String(p.x));
        shape.setAttribute('y1', String(p.y));
        shape.setAttribute('x2', String(p.x));
        shape.setAttribute('y2', String(p.y));
        shape.setAttribute('stroke', color);
        shape.setAttribute('stroke-width', String(width));
        shape.setAttribute('stroke-linecap', 'round');
        if (t === 'arrow') {
          arrowhead = document.createElementNS(SVG_NS, 'polygon');
          arrowhead.setAttribute('fill', color);
          arrowhead.setAttribute('points', '0,0 0,0 0,0');
        }
      }
      wrapper.appendChild(shape);
      if (arrowhead) wrapper.appendChild(arrowhead);
      fg.appendChild(wrapper);
      shapeRef.current = {
        tool: t as 'rect' | 'circle' | 'line' | 'arrow',
        wrapper,
        shape,
        arrowhead,
        startX: p.x,
        startY: p.y,
      };
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    const target = e.target as Element;
    const handleEl = target.closest(`[${HANDLE_ATTR}]`);
    const handle = handleEl?.getAttribute(HANDLE_ATTR) ?? null;

    if (handle === 'follow-link' && selectedIds.length === 1) {
      const targetPage = linkedObjectTargetsRef.current?.[selectedIds[0]];
      if (targetPage !== undefined) {
        e.preventDefault();
        onFollowLinkRef.current?.(targetPage);
      }
      return;
    }

    if (handle === 'link' && selectedIds.length === 1) {
      e.stopPropagation();
      e.nativeEvent.stopPropagation();
      const obj = findObjectById(svgEl, selectedIds[0]);
      if (!obj) return;
      const vb = svgEl.viewBox.baseVal;
      if (vb && vb.width > 0 && vb.height > 0) {
        const box = transformedBox(svgEl, obj);
        onRequestLinkRef.current?.({
          objectId: selectedIds[0],
          box: {
            xFrac: box.minX / vb.width,
            yFrac: box.minY / vb.height,
            wFrac: (box.maxX - box.minX) / vb.width,
            hFrac: (box.maxY - box.minY) / vb.height,
          },
        });
      }
      return;
    }

    if (handle === 'rotate' && selectedIds.length === 1) {
      const obj = findObjectById(svgEl, selectedIds[0]);
      if (!obj) return;
      const box = transformedBox(svgEl, obj);
      const pivot = {
        x: (box.minX + box.maxX) / 2,
        y: (box.minY + box.maxY) / 2,
      };
      const userPt = toRootUser(e.clientX, e.clientY);
      const startAngleDeg =
        Math.atan2(userPt.y - pivot.y, userPt.x - pivot.x) * (180 / Math.PI);
      dragRef.current = {
        id: selectedIds[0],
        mode: 'rotate',
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        m0: readEditMatrix(obj),
        pivot,
        startAngleDeg,
      };
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    if (handle && CORNER_SET.has(handle) && selectedIds.length === 1) {
      const corner = handle as Corner;
      const obj = findObjectById(svgEl, selectedIds[0]);
      if (!obj) return;
      const box = transformedBox(svgEl, obj);
      const cornerPt: Record<Corner, { x: number; y: number }> = {
        nw: { x: box.minX, y: box.minY },
        ne: { x: box.maxX, y: box.minY },
        sw: { x: box.minX, y: box.maxY },
        se: { x: box.maxX, y: box.maxY },
      };
      const opposite: Record<Corner, Corner> = {
        nw: 'se',
        ne: 'sw',
        sw: 'ne',
        se: 'nw',
      };
      dragRef.current = {
        id: selectedIds[0],
        mode: 'resize',
        startX: e.clientX,
        startY: e.clientY,
        m0: readEditMatrix(obj),
        moved: false,
        anchor: cornerPt[opposite[corner]],
        startCorner: cornerPt[corner],
      };
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    const id =
      objectIdForTarget(svgEl, target) ??
      objectNearClient(svgEl, e.clientX, e.clientY);

    if (id && (e.metaKey || e.ctrlKey)) {
      const targetPage = linkedObjectTargetsRef.current?.[id];
      if (targetPage !== undefined) {
        e.preventDefault();
        onFollowLinkRef.current?.(targetPage);
        return;
      }
    }

    if (!id) {
      dragRef.current = {
        mode: 'marquee',
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        startUser: toRootUser(e.clientX, e.clientY),
        baseSelection: e.shiftKey ? [...selectedIds] : [],
      };
      if (!e.shiftKey) setSelectedIds([]);
      containerRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    const nextSelection = e.shiftKey
      ? selectedIds.includes(id)
        ? selectedIds.filter((s) => s !== id)
        : [...selectedIds, id]
      : selectedIds.includes(id)
        ? selectedIds
        : [id];
    setSelectedIds(nextSelection);

    if (!nextSelection.includes(id)) return;
    const items = nextSelection
      .map((sid) => {
        const o = findObjectById(svgEl, sid);
        return o ? { id: sid, m0: readEditMatrix(o) } : null;
      })
      .filter((it): it is { id: string; m0: DOMMatrix } => it !== null);
    dragRef.current = {
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      items,
    };
    containerRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const zoomPan = zoomPanRef.current;
    if (zoomPan) {
      zoom.panBy(e.clientX - zoomPan.x, e.clientY - zoomPan.y);
      zoomPanRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    const stroke = strokeRef.current;
    if (stroke) {
      const p = toForegroundPoint(e.clientX, e.clientY);
      stroke.d += ` L ${p.x} ${p.y}`;
      stroke.path.setAttribute('d', stroke.d);
      return;
    }
    if (toolRef.current === 'eraser') {
      if (e.buttons === 1) eraseAt(e.clientX, e.clientY);
      return;
    }

    const shape = shapeRef.current;
    if (shape) {
      const p = toForegroundPoint(e.clientX, e.clientY);
      const { startX, startY, tool: shapeTool, shape: el, arrowhead } = shape;
      if (shapeTool === 'rect') {
        const x = Math.min(startX, p.x);
        const y = Math.min(startY, p.y);
        el.setAttribute('x', String(x));
        el.setAttribute('y', String(y));
        el.setAttribute('width', String(Math.abs(p.x - startX)));
        el.setAttribute('height', String(Math.abs(p.y - startY)));
      } else if (shapeTool === 'circle') {
        const cx = (startX + p.x) / 2;
        const cy = (startY + p.y) / 2;
        const rx = Math.abs(p.x - startX) / 2;
        const ry = Math.abs(p.y - startY) / 2;
        el.setAttribute('cx', String(cx));
        el.setAttribute('cy', String(cy));
        el.setAttribute('rx', String(rx));
        el.setAttribute('ry', String(ry));
      } else {
        el.setAttribute('x2', String(p.x));
        el.setAttribute('y2', String(p.y));
        if (arrowhead) {
          const angle = Math.atan2(p.y - startY, p.x - startX);
          const headLen = Math.max(
            12,
            Number(el.getAttribute('stroke-width') ?? 2) * 4
          );
          const headWidth = headLen * 0.6;
          const tipX = p.x;
          const tipY = p.y;
          const baseX = p.x - headLen * Math.cos(angle);
          const baseY = p.y - headLen * Math.sin(angle);
          const leftX = baseX + headWidth * Math.sin(angle);
          const leftY = baseY - headWidth * Math.cos(angle);
          const rightX = baseX - headWidth * Math.sin(angle);
          const rightY = baseY + headWidth * Math.cos(angle);
          arrowhead.setAttribute(
            'points',
            `${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`
          );
        }
      }
      return;
    }

    const drag = dragRef.current;
    const svgEl = svgRef.current;
    if (!drag || !svgEl) return;
    const cdx = e.clientX - drag.startX;
    const cdy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(cdx, cdy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;

    if (drag.mode === 'marquee') {
      const marquee = marqueeRef.current;
      const start = drag.startUser;
      if (!marquee || !start) return;
      const cur = toRootUser(e.clientX, e.clientY);
      marquee.setAttribute('x', String(Math.min(start.x, cur.x)));
      marquee.setAttribute('y', String(Math.min(start.y, cur.y)));
      marquee.setAttribute('width', String(Math.abs(cur.x - start.x)));
      marquee.setAttribute('height', String(Math.abs(cur.y - start.y)));
      marquee.style.display = '';
      return;
    }

    const { ux, uy } = toUserDelta(cdx, cdy);

    if (drag.mode === 'move' && drag.items) {
      for (const item of drag.items) {
        const obj = findObjectById(svgEl, item.id);
        if (obj)
          applyEditMatrix(
            obj,
            new DOMMatrix().translateSelf(ux, uy).multiply(item.m0)
          );
      }
      renderSelection(drag.items.map((it) => it.id));
      return;
    }

    if (
      drag.mode === 'resize' &&
      drag.id &&
      drag.m0 &&
      drag.anchor &&
      drag.startCorner
    ) {
      const obj = findObjectById(svgEl, drag.id);
      if (!obj) return;
      const { anchor, startCorner } = drag;
      const denomX = startCorner.x - anchor.x;
      const denomY = startCorner.y - anchor.y;
      const sx =
        Math.abs(denomX) < 0.001
          ? 1
          : Math.max(MIN_SCALE, (startCorner.x + ux - anchor.x) / denomX);
      const sy =
        Math.abs(denomY) < 0.001
          ? 1
          : Math.max(MIN_SCALE, (startCorner.y + uy - anchor.y) / denomY);
      const a = new DOMMatrix()
        .translateSelf(anchor.x, anchor.y)
        .scaleSelf(sx, sy)
        .translateSelf(-anchor.x, -anchor.y);
      applyEditMatrix(obj, a.multiply(drag.m0));
      renderSelection([drag.id]);
      return;
    }

    if (
      drag.mode === 'rotate' &&
      drag.id &&
      drag.m0 &&
      drag.pivot &&
      drag.startAngleDeg !== undefined
    ) {
      const obj = findObjectById(svgEl, drag.id);
      if (!obj) return;
      const userPt = toRootUser(e.clientX, e.clientY);
      const currentAngle =
        Math.atan2(userPt.y - drag.pivot.y, userPt.x - drag.pivot.x) *
        (180 / Math.PI);
      const deltaDeg = currentAngle - drag.startAngleDeg;
      const r = new DOMMatrix()
        .translateSelf(drag.pivot.x, drag.pivot.y)
        .rotateSelf(deltaDeg)
        .translateSelf(-drag.pivot.x, -drag.pivot.y);
      applyEditMatrix(obj, r.multiply(drag.m0));
      renderSelection([drag.id]);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (zoomPanRef.current) {
      zoomPanRef.current = null;
      setPanning(false);
      try {
        containerRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Capture may already be gone; nothing to release.
      }
      return;
    }
    try {
      containerRef.current?.releasePointerCapture(e.pointerId);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'NotFoundError')) {
        throw err;
      }
    }

    if (strokeRef.current) {
      const svgEl = svgRef.current;
      strokeRef.current = null;
      if (svgEl) objectsRef.current = ensureObjectIds(svgEl);
      emitChange();
      return;
    }
    const shape = shapeRef.current;
    if (shape) {
      const svgEl = svgRef.current;
      shapeRef.current = null;
      const p = toForegroundPoint(e.clientX, e.clientY);
      const dx = Math.abs(p.x - shape.startX);
      const dy = Math.abs(p.y - shape.startY);
      if (dx < 5 && dy < 5) {
        shape.wrapper.remove();
        if (svgEl) objectsRef.current = ensureObjectIds(svgEl);
        return;
      }
      if (svgEl) objectsRef.current = ensureObjectIds(svgEl);
      const newId = shape.wrapper.getAttribute('data-edit-id');
      if (newId) setSelectedIds([newId]);
      emitChange();
      return;
    }
    if (toolRef.current === 'eraser') {
      if (erasedRef.current) emitChange();
      erasedRef.current = false;
      return;
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if (drag.mode === 'marquee') {
      if (marqueeRef.current) marqueeRef.current.style.display = 'none';
      const svgEl = svgRef.current;
      const base = drag.baseSelection ?? [];
      if (!drag.moved || !svgEl || !drag.startUser) {
        setSelectedIds(base);
        return;
      }
      const cur = toRootUser(e.clientX, e.clientY);
      const box: Box = {
        minX: Math.min(drag.startUser.x, cur.x),
        minY: Math.min(drag.startUser.y, cur.y),
        maxX: Math.max(drag.startUser.x, cur.x),
        maxY: Math.max(drag.startUser.y, cur.y),
      };
      const merged = [...base];
      for (const info of objectsRef.current) {
        const obj = findObjectById(svgEl, info.id);
        if (
          obj &&
          boxesIntersect(box, transformedBox(svgEl, obj)) &&
          !merged.includes(info.id)
        ) {
          merged.push(info.id);
        }
      }
      setSelectedIds(merged);
      return;
    }

    if (drag.moved) emitChange();
  };

  useNotebookZoomGestures(zoom);

  useEffect(() => {
    const setSpace = (down: boolean) => {
      spaceDownRef.current = down;
      setSpaceDown(down);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')) return;
      if (e.code === 'Space') setSpace(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpace(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const cursor =
    tool === 'pen' || tool === 'highlighter' || isShapeTool(tool)
      ? 'crosshair'
      : tool === 'eraser'
        ? 'cell'
        : tool === 'text'
          ? 'text'
          : 'default';

  return (
    <div
      data-no-drag="true"
      className={`relative h-full w-full ${className ?? ''}`}
    >
      <div
        ref={(el) => {
          containerRef.current = el;
          zoom.setContainer(el);
        }}
        tabIndex={0}
        className="h-full w-full touch-none select-none overflow-hidden outline-hidden"
        style={{ cursor: panning || spaceDown ? 'grabbing' : cursor }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        role="presentation"
      >
        <div
          ref={svgHostRef}
          className="h-full w-full"
          style={{
            transform: zoom.transform,
            transformOrigin: '0 0',
            willChange: zoom.isZoomed ? 'transform' : undefined,
            transition:
              reducedMotion || panning ? undefined : 'transform 120ms ease-out',
          }}
        />
      </div>

      {editing && (
        <textarea
          aria-label="Text"
          ref={textareaRef}
          value={editing.value}
          onChange={(e) =>
            setEditing((prev) =>
              prev ? { ...prev, value: e.target.value } : prev
            )
          }
          onBlur={applyTextEdit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              cancellingRef.current = true;
              if (
                editing &&
                editing.isPlaceholder &&
                editing.value === editing.initialValue
              ) {
                const svgEl = svgRef.current;
                const obj = svgEl ? findObjectById(svgEl, editing.id) : null;
                if (obj && svgEl) {
                  obj.remove();
                  objectsRef.current = ensureObjectIds(svgEl);
                  setSelectedIds([]);
                  emitChange();
                }
              }
              lastEditingCloseAtRef.current = Date.now();
              setEditing(null);
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              applyTextEdit();
            }
          }}
          className="absolute z-10 resize-none rounded-sm border-2 border-indigo-500 bg-white/95 px-1 py-0.5 leading-tight text-slate-900 shadow-lg outline-hidden"
          style={{
            left: editing.left,
            top: editing.top,
            width: editing.width,
            minHeight: editing.height,
          }}
        />
      )}
    </div>
  );
};
