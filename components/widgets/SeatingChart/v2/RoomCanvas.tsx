import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FurnitureItem, RoomFrontSide } from '@/types';
import { Minus, Plus } from 'lucide-react';
import { IconButton } from '@/components/common/IconButton';
import { tourAttr } from '@/config/tourAnchors';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  useStimulusZoom,
} from '@/components/quiz/useStimulusZoom';
import {
  MAX_ROOM,
  chartBox,
  fitRoom,
  handleCursor,
  minRoomFor,
  pieceBounds,
  snapTo,
  stretchChart,
  stretchFor,
  resizePiece,
  groupBox,
  scaleGroup,
  rotateGroup,
  type GroupBox,
  rotationToward,
  snapMove,
  type Guide,
  type Handle,
  type RoomSize,
} from './roomModel';
import { SeatPiece } from './SeatPiece';
import { nameCaps } from './seatText';
import type { SeatOccupant } from './seatText';

export type CanvasMode = 'view' | 'seats' | 'room';

export interface RoomCanvasProps {
  room: RoomSize;
  furniture: FurnitureItem[];
  mode: CanvasMode;
  /** Side of the room the board is on. */
  frontSide?: RoomFrontSide;
  occupantsBySeat: Map<string, SeatOccupant[]>;
  showPhotos: boolean;
  /** Room mode: the selected pieces. */
  selectedIds: ReadonlySet<string>;
  onSelect: (ids: Set<string>) => void;
  /** Room mode: a finished move, resize or rotate. */
  onFurnitureChange: (next: FurnitureItem[]) => void;
  /** Room mode: buttons that float beside the selected pieces. */
  selectionToolbar?: React.ReactNode;
  /** Room mode: the room's walls dragged to a new size. */
  onRoomResize?: (next: RoomSize) => void;
  /** Widget id, for the live tour anchors on the room's resize handles. */
  widgetId?: string;
  highlightSeatId?: string | null;
  /** The student Pick random landed on; at a shared seat only they light up. */
  pickedStudentId?: string | null;
  /** Seats mode: the student picked up, by tapping a name or a seat. */
  activeStudentId?: string | null;
  onPickStudent?: (studentId: string | null) => void;
  /** Seats mode: put a student on a seat, or off every seat with `null`. */
  onPlaceStudent?: (studentId: string, seatId: string | null) => void;
  /** Seats mode: an image file dropped on a seated student. */
  onPhotoDrop?: (studentId: string, file: File) => void;
  /** Space around the room inside the canvas, in screen px. */
  padding?: number;
  /** Extra classes for the canvas frame. */
  className?: string;
  /** Rendered over the room, in screen space (for floating toolbars). */
  overlay?: (frame: {
    toScreen: (x: number, y: number) => { x: number; y: number };
    scale: number;
  }) => React.ReactNode;
  ariaLabel?: string;
}

type Gesture =
  | {
      kind: 'move';
      ids: Set<string>;
      startX: number;
      startY: number;
      moved: boolean;
      origin: FurnitureItem[];
      box: { x: number; y: number; w: number; h: number };
    }
  | {
      kind: 'resize';
      id: string;
      handle: Handle;
      startX: number;
      startY: number;
      origin: FurnitureItem;
    }
  | { kind: 'rotate'; id: string; origin: FurnitureItem }
  | {
      kind: 'group-resize';
      handle: 'ne' | 'nw' | 'se' | 'sw';
      startX: number;
      startY: number;
      origin: FurnitureItem[];
      box: GroupBox;
    }
  | { kind: 'group-rotate'; origin: FurnitureItem[]; box: GroupBox }
  | {
      kind: 'room';
      edge: RoomEdge;
      startX: number;
      startY: number;
      scale: number;
      origin: RoomSize;
      min: RoomSize;
    }
  | {
      kind: 'marquee';
      startX: number;
      startY: number;
      additive: boolean;
      moved: boolean;
    };

type RoomEdge = 'e' | 's' | 'se';

const HANDLES: { h: Handle; x: number; y: number }[] = [
  { h: 'nw', x: 0, y: 0 },
  { h: 'n', x: 0.5, y: 0 },
  { h: 'ne', x: 1, y: 0 },
  { h: 'e', x: 1, y: 0.5 },
  { h: 'se', x: 1, y: 1 },
  { h: 's', x: 0.5, y: 1 },
  { h: 'sw', x: 0, y: 1 },
  { h: 'w', x: 0, y: 0.5 },
];

const GROUP_CORNERS: { h: 'nw' | 'ne' | 'se' | 'sw'; x: number; y: number }[] =
  [
    { h: 'nw', x: 0, y: 0 },
    { h: 'ne', x: 1, y: 0 },
    { h: 'se', x: 1, y: 1 },
    { h: 'sw', x: 0, y: 1 },
  ];

/** Turn for a group from its centre to the pointer; the handle starts below, so straight down is 0. */
const groupAngle = (box: GroupBox, px: number, py: number, free: boolean) => {
  const deg =
    (Math.atan2(py - (box.y + box.h / 2), px - (box.x + box.w / 2)) * 180) /
      Math.PI -
    90;
  const snapped = free ? Math.round(deg) : Math.round(deg / 15) * 15;
  return ((snapped % 360) + 360) % 360;
};

const isImageDrag = (e: React.DragEvent) =>
  Array.from(e.dataTransfer.items ?? []).some(
    (i) => i.kind === 'file' && i.type.startsWith('image/')
  );

/** The room, scaled to fit its frame, with every gesture the editor needs. */
export const RoomCanvas: React.FC<RoomCanvasProps> = ({
  room: savedRoom,
  furniture,
  mode,
  frontSide = 'top',
  occupantsBySeat,
  showPhotos,
  selectedIds,
  onSelect,
  onFurnitureChange,
  onRoomResize,
  selectionToolbar,
  widgetId,
  highlightSeatId,
  pickedStudentId,
  activeStudentId,
  onPickStudent,
  onPlaceStudent,
  onPhotoDrop,
  padding = 16,
  className = '',
  overlay,
  ariaLabel,
}) => {
  const frameRef = useRef<HTMLDivElement | null>(null);
  // Ctrl + scroll, a trackpad pinch or a two-finger pinch zoom the chart, not the page; in View a zoomed chart pans by dragging.
  const { zoom, scrollerRef, zoomIn, zoomOut, resetZoom } = useStimulusZoom({
    dragPan: mode === 'view',
  });
  // At 100% or less nothing scrolls; a scrollbar there would refit the chart and shake it.
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el || zoom > 1) return;
    el.scrollLeft = 0;
    el.scrollTop = 0;
  }, [zoom]);
  const frameCallbackRef = useCallback(
    (el: HTMLDivElement | null) => {
      frameRef.current = el;
      scrollerRef(el);
    },
    [scrollerRef]
  );
  const roomRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  const [draft, setDraft] = useState<FurnitureItem[] | null>(null);
  const [draftRoom, setDraftRoom] = useState<RoomSize | null>(null);
  const [groupTurn, setGroupTurn] = useState<{
    box: GroupBox;
    deg: number;
  } | null>(null);
  const room = draftRoom ?? savedRoom;
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [dropSeat, setDropSeat] = useState<string | null>(null);
  const gesture = useRef<Gesture | null>(null);

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => setFrame({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Outside the room editor the chart is cropped to the furniture and stretched to fill the frame.
  const chart = useMemo(() => {
    if (mode === 'room')
      return {
        furniture: draft ?? furniture,
        box: { x: 0, y: 0, w: room.w, h: room.h },
      };
    const box = chartBox(furniture, room, frontSide);
    const avail = {
      w: Math.max(1, frame.w - padding * 2),
      h: Math.max(1, frame.h - padding * 2),
    };
    const { ax, ay } = stretchFor(box, avail);
    return stretchChart(furniture, box, ax, ay);
  }, [mode, draft, furniture, room, frontSide, frame, padding]);
  const shown = chart.furniture;
  const box = chart.box;
  // Zoomed in, the chart grows past the frame and the frame scrolls; zoomed out, it sits centred.
  const zoomed = { w: frame.w * zoom, h: frame.h * zoom };
  const content = {
    w: Math.max(frame.w, zoomed.w),
    h: Math.max(frame.h, zoomed.h),
  };
  const base = fitRoom(box, zoomed, padding);
  const fit = {
    scale: base.scale,
    x: base.x + (content.w - zoomed.w) / 2,
    y: base.y + (content.h - zoomed.h) / 2,
  };
  const byId = useMemo(() => new Map(shown.map((f) => [f.id, f])), [shown]);
  const nameCap = useMemo(
    () => nameCaps(shown, (id) => occupantsBySeat.get(id) ?? [], showPhotos),
    [shown, occupantsBySeat, showPhotos]
  );

  // Pointer position in room units, through any scaling of the widget itself.
  const toRoom = (clientX: number, clientY: number) => {
    const el = roomRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const s = rect.width / room.w || 1;
    return { x: (clientX - rect.left) / s, y: (clientY - rect.top) / s };
  };

  const seatAt = (clientX: number, clientY: number): string | null => {
    const hit = document
      .elementsFromPoint(clientX, clientY)
      .find((el) => el instanceof HTMLElement && el.dataset.seatId);
    return hit instanceof HTMLElement ? (hit.dataset.seatId ?? null) : null;
  };

  const finish = (next: FurnitureItem[] | null) => {
    gesture.current = null;
    setGroupTurn(null);
    setGuides([]);
    setMarquee(null);
    if (next) onFurnitureChange(next);
    setDraft(null);
    setDraftRoom(null);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    // The button came up somewhere we didn't hear about: end the gesture there.
    if (e.buttons === 0) {
      onPointerUp(e);
      return;
    }
    if (g.kind === 'room') {
      const grow = (from: number, d: number, lo: number, hi: number) =>
        Math.min(hi, Math.max(lo, snapTo(from + d / g.scale)));
      setDraftRoom({
        w: g.edge.includes('e')
          ? grow(g.origin.w, e.clientX - g.startX, g.min.w, MAX_ROOM.w)
          : g.origin.w,
        h: g.edge.includes('s')
          ? grow(g.origin.h, e.clientY - g.startY, g.min.h, MAX_ROOM.h)
          : g.origin.h,
      });
      return;
    }
    const p = toRoom(e.clientX, e.clientY);
    if (g.kind === 'move') {
      const dx = p.x - g.startX;
      const dy = p.y - g.startY;
      if (!g.moved && Math.hypot(dx, dy) < 3) return;
      g.moved = true;
      const others = g.origin.filter((f) => !g.ids.has(f.id));
      const snap = snapMove(g.box, dx, dy, others, room, e.altKey);
      setGuides(snap.guides);
      setDraft(
        g.origin.map((f) =>
          g.ids.has(f.id) ? { ...f, x: f.x + snap.dx, y: f.y + snap.dy } : f
        )
      );
    } else if (g.kind === 'resize') {
      const next = resizePiece(
        g.origin,
        g.handle,
        p.x - g.startX,
        p.y - g.startY,
        { free: e.altKey, square: e.shiftKey }
      );
      setDraft(furniture.map((f) => (f.id === g.id ? next : f)));
    } else if (g.kind === 'rotate') {
      const rotation = rotationToward(g.origin, p.x, p.y, e.shiftKey);
      setDraft(furniture.map((f) => (f.id === g.id ? { ...f, rotation } : f)));
    } else if (g.kind === 'group-resize' || g.kind === 'group-rotate') {
      const next =
        g.kind === 'group-resize'
          ? scaleGroup(
              g.origin,
              g.box,
              g.handle,
              p.x - g.startX,
              p.y - g.startY
            )
          : rotateGroup(
              g.origin,
              g.box.x + g.box.w / 2,
              g.box.y + g.box.h / 2,
              groupAngle(g.box, p.x, p.y, e.shiftKey)
            );
      if (g.kind === 'group-rotate')
        setGroupTurn({
          box: g.box,
          deg: groupAngle(g.box, p.x, p.y, e.shiftKey),
        });
      const byNew = new Map(next.map((f) => [f.id, f]));
      setDraft(furniture.map((f) => byNew.get(f.id) ?? f));
    } else if (g.kind === 'marquee') {
      if (!g.moved && Math.hypot(p.x - g.startX, p.y - g.startY) < 4) return;
      g.moved = true;
      setMarquee({ x1: g.startX, y1: g.startY, x2: p.x, y2: p.y });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'room') {
      if (
        draftRoom &&
        (draftRoom.w !== g.origin.w || draftRoom.h !== g.origin.h)
      )
        onRoomResize?.(draftRoom);
      finish(null);
      return;
    }
    if (g.kind === 'marquee') {
      if (g.moved && marquee) {
        const x1 = Math.min(marquee.x1, marquee.x2);
        const x2 = Math.max(marquee.x1, marquee.x2);
        const y1 = Math.min(marquee.y1, marquee.y2);
        const y2 = Math.max(marquee.y1, marquee.y2);
        const hit = furniture
          .filter((f) => {
            const cx = f.x + f.width / 2;
            const cy = f.y + f.height / 2;
            return cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2;
          })
          .map((f) => f.id);
        onSelect(new Set(g.additive ? [...selectedIds, ...hit] : hit));
      } else if (!g.additive) onSelect(new Set());
      finish(null);
      return;
    }
    if (g.kind === 'move' && !g.moved) {
      finish(null);
      return;
    }
    finish(draft);
    void e;
  };

  const startPieceDrag = (e: React.PointerEvent, id: string) => {
    if (mode !== 'room' || e.button !== 0) return;
    e.stopPropagation();
    frameRef.current?.focus({ preventScroll: true });
    let ids: Set<string>;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      ids = new Set(selectedIds);
      if (ids.has(id)) ids.delete(id);
      else ids.add(id);
      onSelect(ids);
      return;
    }
    ids = selectedIds.has(id) ? new Set(selectedIds) : new Set([id]);
    if (!selectedIds.has(id)) onSelect(ids);
    const sel = furniture.filter((f) => ids.has(f.id)).map(pieceBounds);
    const minX = Math.min(...sel.map((b) => b.minX));
    const minY = Math.min(...sel.map((b) => b.minY));
    const p = toRoom(e.clientX, e.clientY);
    gesture.current = {
      kind: 'move',
      ids,
      startX: p.x,
      startY: p.y,
      moved: false,
      origin: furniture,
      box: {
        x: minX,
        y: minY,
        w: Math.max(...sel.map((b) => b.maxX)) - minX,
        h: Math.max(...sel.map((b) => b.maxY)) - minY,
      },
    };
    frameRef.current?.setPointerCapture(e.pointerId);
  };

  const startHandle = (
    e: React.PointerEvent,
    id: string,
    handle: Handle | 'rotate'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const origin = furniture.find((f) => f.id === id);
    if (!origin) return;
    const p = toRoom(e.clientX, e.clientY);
    gesture.current =
      handle === 'rotate'
        ? { kind: 'rotate', id, origin }
        : { kind: 'resize', id, handle, startX: p.x, startY: p.y, origin };
    frameRef.current?.setPointerCapture(e.pointerId);
  };

  const startGroupHandle = (
    e: React.PointerEvent,
    handle: 'ne' | 'nw' | 'se' | 'sw' | 'rotate'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const origin = furniture.filter((f) => selectedIds.has(f.id));
    if (origin.length < 2) return;
    const box = groupBox(origin);
    const p = toRoom(e.clientX, e.clientY);
    gesture.current =
      handle === 'rotate'
        ? { kind: 'group-rotate', origin, box }
        : {
            kind: 'group-resize',
            handle,
            startX: p.x,
            startY: p.y,
            origin,
            box,
          };
    frameRef.current?.setPointerCapture(e.pointerId);
  };

  const startRoomResize = (e: React.PointerEvent, edge: RoomEdge) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    gesture.current = {
      kind: 'room',
      edge,
      startX: e.clientX,
      startY: e.clientY,
      scale:
        (roomRef.current?.getBoundingClientRect().width ?? 0) / room.w ||
        fit.scale ||
        1,
      origin: savedRoom,
      min: minRoomFor(furniture),
    };
    frameRef.current?.setPointerCapture(e.pointerId);
  };

  const onFramePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (mode === 'room') {
      frameRef.current?.focus({ preventScroll: true });
      const p = toRoom(e.clientX, e.clientY);
      gesture.current = {
        kind: 'marquee',
        startX: p.x,
        startY: p.y,
        additive: e.shiftKey || e.ctrlKey || e.metaKey,
        moved: false,
      };
      frameRef.current?.setPointerCapture(e.pointerId);
    } else if (mode === 'seats') {
      // Tapping a seat while holding a student puts them there.
      const seat = seatAt(e.clientX, e.clientY);
      if (seat && activeStudentId) {
        onPlaceStudent?.(activeStudentId, seat);
        onPickStudent?.(null);
      } else if (!seat) onPickStudent?.(null);
    }
  };

  const onOccupantPointerDown = (e: React.PointerEvent, studentId: string) => {
    if (mode !== 'seats') return;
    // A held student tapped onto another student's seat swaps them.
    if (activeStudentId && activeStudentId !== studentId) return;
    e.stopPropagation();
    onPickStudent?.(activeStudentId === studentId ? null : studentId);
  };

  const onDragOver = (e: React.DragEvent) => {
    if (mode !== 'seats') return;
    const student = e.dataTransfer.types.includes(
      'application/x-seating-student'
    );
    if (!student && !isImageDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = student ? 'move' : 'copy';
    setDropSeat(seatAt(e.clientX, e.clientY));
  };

  const onDrop = (e: React.DragEvent) => {
    if (mode !== 'seats') return;
    e.preventDefault();
    e.stopPropagation();
    setDropSeat(null);
    const studentId = e.dataTransfer.getData('application/x-seating-student');
    const seat = seatAt(e.clientX, e.clientY);
    if (studentId) {
      onPlaceStudent?.(studentId, seat);
      return;
    }
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith('image/')
    );
    if (!file) return;
    const hit = document
      .elementsFromPoint(e.clientX, e.clientY)
      .find((el) => el instanceof HTMLElement && el.dataset.seatStudent);
    const target =
      (hit instanceof HTMLElement ? hit.dataset.seatStudent : undefined) ??
      (seat ? occupantsBySeat.get(seat)?.[0]?.id : undefined);
    if (target) onPhotoDrop?.(target, file);
  };

  const single =
    mode === 'room' && selectedIds.size === 1
      ? byId.get([...selectedIds][0])
      : undefined;
  const inv = 1 / fit.scale;
  const grouped =
    mode === 'room' && selectedIds.size > 1 && !marquee
      ? shown.filter((f) => selectedIds.has(f.id))
      : [];
  const group =
    grouped.length > 1 ? (groupTurn?.box ?? groupBox(grouped)) : null;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div
        ref={frameCallbackRef}
        tabIndex={mode === 'view' ? -1 : 0}
        aria-label={ariaLabel}
        data-no-drag={zoom > 1 || mode === 'room' ? 'true' : undefined}
        className={`absolute inset-0 outline-hidden select-none ${zoom > 1 ? 'overflow-auto touch-pan-x touch-pan-y' : 'overflow-hidden touch-none'}`}
        onPointerDown={onFramePointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => finish(null)}
        onLostPointerCapture={onPointerUp}
        onDragOver={onDragOver}
        onDragLeave={() => setDropSeat(null)}
        onDrop={onDrop}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none"
          style={{ width: content.w, height: content.h }}
        />
        <div
          ref={roomRef}
          data-no-drag={mode === 'view' ? undefined : 'true'}
          className="absolute origin-top-left"
          style={{
            left: fit.x,
            top: fit.y,
            width: room.w,
            height: room.h,
            transform: `scale(${fit.scale})`,
          }}
        >
          <div
            className="absolute rounded-2xl bg-slate-50 border border-slate-300"
            style={{
              left: box.x,
              top: box.y,
              width: box.w,
              height: box.h,
              ...(mode === 'room'
                ? {
                    backgroundImage:
                      'radial-gradient(circle, rgb(148 163 184 / 0.45) 1.2px, transparent 1.2px)',
                    backgroundSize: '20px 20px',
                  }
                : {}),
            }}
          />
          <FrontMarker box={box} side={frontSide} />

          {shown.map((item) => {
            const shared = (occupantsBySeat.get(item.id)?.length ?? 0) > 1;
            const tone =
              highlightSeatId === item.id && !shared
                ? 'highlight'
                : mode === 'room' && selectedIds.has(item.id)
                  ? 'selected'
                  : mode === 'seats' && dropSeat === item.id
                    ? 'target'
                    : null;
            return (
              <SeatPiece
                key={item.id}
                onPiecePointerDown={(e) => startPieceDrag(e, item.id)}
                className={mode === 'room' ? 'cursor-move' : ''}
                item={item}
                occupants={occupantsBySeat.get(item.id) ?? []}
                showPhotos={showPhotos}
                nameCap={nameCap}
                tone={tone}
                pickedStudentId={
                  highlightSeatId === item.id && shared ? pickedStudentId : null
                }
                activeStudentId={mode === 'seats' ? activeStudentId : null}
                {...(mode === 'seats'
                  ? {
                      onOccupantPointerDown,
                      onOccupantDragStart: (e: React.DragEvent, id: string) => {
                        e.dataTransfer.setData(
                          'application/x-seating-student',
                          id
                        );
                        e.dataTransfer.effectAllowed = 'move';
                      },
                    }
                  : {})}
              />
            );
          })}

          {guides.map((g, i) => (
            <div
              key={i}
              aria-hidden="true"
              className="absolute bg-brand-red-primary pointer-events-none"
              style={
                g.axis === 'x'
                  ? { left: g.at - inv / 2, top: 0, width: inv, height: room.h }
                  : { top: g.at - inv / 2, left: 0, height: inv, width: room.w }
              }
            />
          ))}

          {marquee && (
            <div
              aria-hidden="true"
              className="absolute border border-brand-blue-primary bg-brand-blue-primary/10 pointer-events-none"
              style={{
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
                borderWidth: inv,
              }}
            />
          )}

          {mode === 'room' &&
            selectionToolbar &&
            selectedIds.size > 0 &&
            !draft &&
            !draftRoom && (
              <SelectionToolbar
                pieces={shown.filter((f) => selectedIds.has(f.id))}
                inv={inv}
                above={12}
                below={44}
              >
                {selectionToolbar}
              </SelectionToolbar>
            )}

          {mode === 'room' && onRoomResize && (
            <RoomHandles
              room={room}
              inv={inv}
              onStart={startRoomResize}
              anchor={
                widgetId
                  ? tourAttr('seating.room-resize', widgetId, 'seating-chart')
                  : {}
              }
            />
          )}

          {group && (
            <div
              className="absolute z-[15] pointer-events-none border-brand-blue-primary border-dashed"
              style={{
                left: group.x,
                top: group.y,
                width: group.w,
                height: group.h,
                borderWidth: inv,
                transform: groupTurn
                  ? `rotate(${groupTurn.deg}deg)`
                  : undefined,
              }}
            >
              <div
                aria-hidden="true"
                className="absolute left-1/2 bg-brand-blue-primary"
                style={{ top: group.h, width: inv, height: 22 * inv }}
              />
              <div
                role="presentation"
                title="Drag to rotate"
                onPointerDown={(e) => startGroupHandle(e, 'rotate')}
                className="absolute rounded-full bg-white border-brand-blue-primary pointer-events-auto cursor-grab"
                style={{
                  width: 14 * inv,
                  height: 14 * inv,
                  left: group.w / 2 - 7 * inv,
                  top: group.h + 16 * inv,
                  borderWidth: 2 * inv,
                }}
              />
              {GROUP_CORNERS.map((h) => (
                <div
                  key={h.h}
                  role="presentation"
                  title="Drag to resize the group"
                  onPointerDown={(e) => startGroupHandle(e, h.h)}
                  className="absolute bg-white border-brand-blue-primary rounded-[2px] pointer-events-auto"
                  style={{
                    width: 10 * inv,
                    height: 10 * inv,
                    left: group.w * h.x - 5 * inv,
                    top: group.h * h.y - 5 * inv,
                    borderWidth: 1.5 * inv,
                    cursor: h.x === h.y ? 'nwse-resize' : 'nesw-resize',
                  }}
                />
              ))}
            </div>
          )}

          {single && (
            <div
              className="absolute z-[15] pointer-events-none"
              style={{
                left: single.x,
                top: single.y,
                width: single.width,
                height: single.height,
                transform: single.rotation
                  ? `rotate(${single.rotation}deg)`
                  : undefined,
              }}
            >
              <div
                aria-hidden="true"
                className="absolute left-1/2 bg-brand-blue-primary"
                style={{ top: single.height, width: inv, height: 22 * inv }}
              />
              <div
                role="presentation"
                title="Drag to rotate"
                onPointerDown={(e) => startHandle(e, single.id, 'rotate')}
                className="absolute rounded-full bg-white border-brand-blue-primary pointer-events-auto cursor-grab"
                style={{
                  width: 14 * inv,
                  height: 14 * inv,
                  left: single.width / 2 - 7 * inv,
                  top: single.height + 16 * inv,
                  borderWidth: 2 * inv,
                }}
              />
              {HANDLES.map((h) => (
                <div
                  key={h.h}
                  role="presentation"
                  onPointerDown={(e) => startHandle(e, single.id, h.h)}
                  className="absolute bg-white border-brand-blue-primary rounded-[2px] pointer-events-auto"
                  style={{
                    width: 10 * inv,
                    height: 10 * inv,
                    left: single.width * h.x - 5 * inv,
                    top: single.height * h.y - 5 * inv,
                    borderWidth: 1.5 * inv,
                    cursor: handleCursor(h.x, h.y, single),
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <ZoomControls
        zoom={zoom}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onReset={resetZoom}
        widgetId={widgetId}
      />
      {overlay?.({
        scale: fit.scale,
        toScreen: (x, y) => ({
          x: fit.x + x * fit.scale,
          y: fit.y + y * fit.scale,
        }),
      })}
    </div>
  );
};

/** Sits centred above the selection, or below it (clear of the rotate handle) when that would leave the room. */
const SelectionToolbar: React.FC<{
  pieces: FurnitureItem[];
  inv: number;
  above: number;
  below: number;
  children: React.ReactNode;
}> = ({ pieces, inv, above, below: belowGap, children }) => {
  if (pieces.length === 0) return null;
  const b = pieces.map(pieceBounds);
  const minX = Math.min(...b.map((e) => e.minX));
  const maxX = Math.max(...b.map((e) => e.maxX));
  const minY = Math.min(...b.map((e) => e.minY));
  const maxY = Math.max(...b.map((e) => e.maxY));
  const top = minY - above * inv;
  const below = top - 40 * inv < 0;
  return (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute z-20"
      style={{
        left: (minX + maxX) / 2,
        top: below ? maxY + belowGap * inv : top,
        transformOrigin: '0 0',
        transform: `scale(${inv}) translate(-50%, ${below ? '0' : '-100%'})`,
      }}
    >
      {children}
    </div>
  );
};

/** − / % / + in the chart's corner; the % puts the whole chart back in view. */
const ZoomControls: React.FC<{
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  widgetId?: string;
}> = ({ zoom, onZoomIn, onZoomOut, onReset, widgetId }) => (
  <div
    data-no-drag="true"
    className="absolute left-2 bottom-2 flex items-center gap-0.5 rounded-lg bg-white/95 border border-slate-200 shadow-sm p-0.5"
  >
    <IconButton
      icon={<Minus className="w-4 h-4" />}
      label="Zoom out"
      variant="muted"
      size="sm"
      shape="rounded"
      disabled={zoom <= MIN_ZOOM + 0.001}
      onClick={onZoomOut}
      {...(widgetId
        ? tourAttr('seating.zoom-out', widgetId, 'seating-chart')
        : {})}
    />
    <button
      type="button"
      title="Fit the chart"
      onClick={onReset}
      className="h-7 w-12 rounded-md text-xs font-bold tabular-nums text-slate-600 hover:bg-slate-100"
      {...(widgetId
        ? tourAttr('seating.zoom-reset', widgetId, 'seating-chart')
        : {})}
    >
      {Math.round(zoom * 100)}%
    </button>
    <IconButton
      icon={<Plus className="w-4 h-4" />}
      label="Zoom in"
      variant="muted"
      size="sm"
      shape="rounded"
      disabled={zoom >= MAX_ZOOM - 0.001}
      onClick={onZoomIn}
      {...(widgetId
        ? tourAttr('seating.zoom-in', widgetId, 'seating-chart')
        : {})}
    />
  </div>
);

const FrontMarker: React.FC<{
  box: { x: number; y: number; w: number; h: number };
  side: RoomFrontSide;
}> = ({ box, side }) => {
  const across = side === 'top' || side === 'bottom';
  const len = Math.min((across ? box.w : box.h) * 0.45, 420);
  const bar: React.CSSProperties = across
    ? {
        left: box.x + (box.w - len) / 2,
        width: len,
        height: 12,
        top: side === 'top' ? box.y : box.y + box.h - 12,
      }
    : {
        top: box.y + (box.h - len) / 2,
        height: len,
        width: 12,
        left: side === 'left' ? box.x : box.x + box.w - 12,
      };
  const round =
    side === 'top'
      ? 'rounded-b-md'
      : side === 'bottom'
        ? 'rounded-t-md'
        : side === 'left'
          ? 'rounded-r-md'
          : 'rounded-l-md';
  const label: React.CSSProperties = across
    ? {
        left: box.x,
        width: box.w,
        top: side === 'top' ? box.y + 16 : box.y + box.h - 32,
      }
    : {
        // Turned to read along the wall.
        left: side === 'left' ? box.x + 16 : box.x + box.w - 32,
        top: box.y,
        height: box.h,
        writingMode: 'vertical-rl',
        transform: side === 'left' ? 'rotate(180deg)' : undefined,
      };
  return (
    <>
      <div
        aria-hidden="true"
        className={`absolute ${round} bg-slate-300`}
        style={bar}
      />
      <div
        aria-hidden="true"
        className="absolute flex items-center justify-center font-bold uppercase text-slate-400"
        style={{ ...label, fontSize: 13, letterSpacing: '0.12em' }}
      >
        Front
      </div>
    </>
  );
};

/** Grips on the room's right wall, back wall and corner that drag it to a new size. */
const RoomHandles: React.FC<{
  room: RoomSize;
  inv: number;
  onStart: (e: React.PointerEvent, edge: RoomEdge) => void;
  anchor: Record<string, string>;
}> = ({ room, inv, onStart, anchor }) => {
  const grip =
    'absolute bg-white border-slate-400 hover:border-brand-blue-primary hover:bg-brand-blue-lighter shadow-sm pointer-events-auto';
  const long = 48 * inv;
  const thick = 10 * inv;
  return (
    <>
      <div
        role="presentation"
        title="Drag to resize the room"
        onPointerDown={(e) => onStart(e, 'e')}
        className={`${grip} rounded-full cursor-ew-resize`}
        style={{
          left: room.w - thick / 2,
          top: room.h / 2 - long / 2,
          width: thick,
          height: long,
          borderWidth: 2 * inv,
        }}
        {...anchor}
      />
      <div
        role="presentation"
        title="Drag to resize the room"
        onPointerDown={(e) => onStart(e, 's')}
        className={`${grip} rounded-full cursor-ns-resize`}
        style={{
          left: room.w / 2 - long / 2,
          top: room.h - thick / 2,
          width: long,
          height: thick,
          borderWidth: 2 * inv,
        }}
      />
      <div
        role="presentation"
        title="Drag to resize the room"
        onPointerDown={(e) => onStart(e, 'se')}
        className={`${grip} rounded-[3px] cursor-nwse-resize`}
        style={{
          left: room.w - 8 * inv,
          top: room.h - 8 * inv,
          width: 16 * inv,
          height: 16 * inv,
          borderWidth: 2 * inv,
        }}
      />
    </>
  );
};
