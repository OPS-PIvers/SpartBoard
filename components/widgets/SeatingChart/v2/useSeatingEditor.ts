import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  FurnitureItem,
  RoomFrontSide,
  SeatingChartConfig,
  WidgetData,
} from '@/types';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import { rosterGroupMemberIds } from '@/utils/rosterGroups';
import { getRandomInt } from '@/utils/randomHelpers';
import {
  describeBreaks,
  rulesForRoster,
  seatWithRules,
  type SeatResult,
} from '../seatingRules';
import { detachPlan } from '../seatingPlans';
import {
  alignPieces,
  clampToRoom,
  distributePieces,
  duplicatePieces,
  isSeatPiece,
  seatCapacity,
  newPiece,
  orientLayout,
  nudgePieces,
  roomAround,
  reshapeRoom,
  roomFor,
  roomShapeOf,
  rotatePieces,
  type AlignMode,
  type FurnitureType,
  type RoomShape,
  type RoomSize,
} from './roomModel';
import { buildRoomLayout, type RoomLayoutRequest } from './roomLayouts';
import {
  liveSeats,
  placeStudent,
  seatsForClass,
  seatsPatch,
  withClassPlans,
  type ClassMembers,
  type Seats,
} from './seats';
import {
  photoKeyFor,
  useStudentPhotos,
} from '@/components/studentPhotos/photoUtils';
import type { SeatOccupant } from './seatText';
import type { CanvasMode } from './RoomCanvas';

export interface EditorStudent {
  id: string;
  first: string;
  last: string;
  /** "Last, First" for lists. */
  listName: string;
  photoKey: string;
}

interface Snapshot {
  furniture: FurnitureItem[];
  room: RoomSize;
}

const HISTORY_LIMIT = 50;

export const FRONT_SIDES: RoomFrontSide[] = ['top', 'right', 'bottom', 'left'];

const splitName = (full: string): { first: string; last: string } => {
  const parts = full.trim().split(/\s+/);
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
};

/** Everything an editor layout needs: the board's room, its students and every action. */
export function useSeatingEditor(widget: WidgetData) {
  const { updateWidget, addToast, rosters } = useDashboard();
  const { showConfirm } = useDialog();
  const config = widget.config as SeatingChartConfig;
  const rosterMode = config.rosterMode ?? 'class';
  const furniture = useMemo(() => config.furniture ?? [], [config.furniture]);
  const room = useMemo(() => roomFor(config), [config]);
  const frontSide: RoomFrontSide = FRONT_SIDES.includes(
    config.frontSide as RoomFrontSide
  )
    ? (config.frontSide as RoomFrontSide)
    : 'top';
  const showPhotos = config.showPhotos !== false;

  const widgetRoster = useWidgetRoster(widget, { stamp: true });
  const roster = widgetRoster.roster ?? undefined;
  const rosterId = rosterMode === 'class' ? widgetRoster.rosterId : null;
  const noClass = rosterMode === 'class' && !roster;
  const groupsOn = useRosterGroupsGate();
  const photos = useStudentPhotos();

  const [mode, setMode] = useState<CanvasMode>('view');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeStudentId, setActiveStudentId] = useState<string | null>(null);
  const [pickedStudentId, setPickedStudentId] = useState<string | null>(null);

  // Latest config for handlers that run after an await or a pointer gesture.
  const latest = useRef(config);
  useLayoutEffect(() => {
    latest.current = config;
  });

  const patch = useCallback(
    (p: Partial<SeatingChartConfig>) => {
      latest.current = { ...latest.current, ...p };
      updateWidget(widget.id, { config: p });
    },
    [updateWidget, widget.id]
  );

  // --- students ---
  const allStudents = useMemo((): EditorStudent[] => {
    const list =
      rosterMode === 'class'
        ? (roster?.students ?? []).map((s) => ({
            id: s.id,
            first: s.firstName.trim(),
            last: s.lastName.trim(),
            photoKey: photoKeyFor(s),
          }))
        : (config.names ?? '')
            .split('\n')
            .map((n) => n.trim())
            .filter(Boolean)
            .map((n) => ({ id: n, ...splitName(n), photoKey: `name:${n}` }));
    return list
      .map((s) => ({
        ...s,
        listName: s.last ? `${s.last}, ${s.first}` : s.first,
      }))
      .sort(
        (a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first)
      );
  }, [rosterMode, roster, config.names]);

  const poolIds = useMemo(
    () => rosterGroupMemberIds(roster, config.rosterPoolGroupId, groupsOn),
    [roster, config.rosterPoolGroupId, groupsOn]
  );
  const students = useMemo(
    () =>
      poolIds ? allStudents.filter((s) => poolIds.has(s.id)) : allStudents,
    [allStudents, poolIds]
  );
  const studentById = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  // --- seats ---
  const members = useMemo<ClassMembers>(
    () =>
      new Map(rosters.map((r) => [r.id, new Set(r.students.map((s) => s.id))])),
    [rosters]
  );
  const seats = useMemo(
    () => liveSeats(seatsForClass(config, rosterId, members), furniture),
    [config, rosterId, members, furniture]
  );
  const writeSeats = useCallback(
    (next: Seats) => patch(seatsPatch(latest.current, rosterId, next, members)),
    [patch, rosterId, members]
  );
  /** Saves the live seats into this class's active plan, then detaches it; other classes' plans are left alone. */
  const detachClassPlan = () =>
    withClassPlans(
      latest.current,
      rosterId,
      (view) => (view.activePlanId ? detachPlan(view) : null),
      members
    ) ?? {};

  const occupantsBySeat = useMemo(() => {
    const map = new Map<string, SeatOccupant[]>();
    for (const [studentId, seatId] of Object.entries(seats)) {
      const s = studentById.get(studentId);
      if (!s) continue;
      const o: SeatOccupant = {
        id: s.id,
        first: s.first,
        last: s.last,
        photoKey: s.photoKey,
        photoUrl: photos.urlFor(s.photoKey),
      };
      const list = map.get(seatId);
      if (list) list.push(o);
      else map.set(seatId, [o]);
    }
    return map;
  }, [seats, studentById, photos]);

  const unseated = useMemo(
    () => students.filter((s) => !seats[s.id]),
    [students, seats]
  );

  // --- room history ---
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const syncHist = () =>
    setHist({ undo: undoStack.current.length, redo: redoStack.current.length });

  const commitRoom = useCallback(
    (
      next: FurnitureItem[],
      nextRoom?: RoomSize,
      extra?: Partial<SeatingChartConfig>
    ) => {
      const cur = latest.current;
      undoStack.current = [
        ...undoStack.current.slice(-(HISTORY_LIMIT - 1)),
        { furniture: cur.furniture ?? [], room: roomFor(cur) },
      ];
      redoStack.current = [];
      syncHist();
      const r = nextRoom ?? roomAround(next, roomFor(cur));
      patch({ furniture: next, room: r, ...extra });
    },
    [patch]
  );

  const restore = (from: typeof undoStack, to: typeof undoStack) => {
    const snap = from.current.pop();
    if (!snap) return;
    const cur = latest.current;
    to.current.push({ furniture: cur.furniture ?? [], room: roomFor(cur) });
    syncHist();
    patch({ furniture: snap.furniture, room: snap.room });
    setSelectedIds(new Set());
  };
  const undo = () => restore(undoStack, redoStack);
  const redo = () => restore(redoStack, undoStack);

  // --- room actions ---
  const addPiece = (type: FurnitureType) => {
    const piece = newPiece(type, room, furniture);
    commitRoom([...furniture, piece]);
    setSelectedIds(new Set([piece.id]));
  };

  // Seats on removed pieces are kept, so Undo brings the students back.
  const deleteSelected = () => {
    if (selectedIds.size === 0) return;
    commitRoom(
      furniture.filter((f) => !selectedIds.has(f.id)),
      room
    );
    setSelectedIds(new Set());
  };

  const duplicateSelected = () => {
    if (selectedIds.size === 0) return;
    const { furniture: next, newIds } = duplicatePieces(
      furniture,
      selectedIds,
      room
    );
    commitRoom(next);
    setSelectedIds(newIds);
  };

  const rotateSelected = (delta: number) =>
    selectedIds.size > 0 &&
    commitRoom(rotatePieces(furniture, selectedIds, delta));

  const nudgeSelected = (dx: number, dy: number) =>
    selectedIds.size > 0 &&
    commitRoom(nudgePieces(furniture, selectedIds, dx, dy, room), room);

  const align = (m: AlignMode) =>
    commitRoom(alignPieces(furniture, selectedIds, m));
  const distribute = (axis: 'x' | 'y') =>
    commitRoom(distributePieces(furniture, selectedIds, axis));

  const updatePiece = (id: string, change: Partial<FurnitureItem>) =>
    commitRoom(
      furniture.map((f) =>
        f.id === id ? clampToRoom({ ...f, ...change }, room) : f
      )
    );

  const setRoomSize = (next: RoomSize) =>
    commitRoom(
      furniture.map((f) => clampToRoom(f, next)),
      next
    );

  const roomShape = roomShapeOf(room);
  const setRoomShape = (shape: RoomShape) => {
    if (shape === roomShape) return;
    const next = reshapeRoom(furniture, room, shape, frontSide);
    commitRoom(next.furniture, next.room);
  };

  /** Asks before a new room replaces the furniture; seats in every class are cleared. */
  const confirmReplace = async (title: string, confirmLabel: string) => {
    if (furniture.length === 0) return true;
    const anySeats =
      Object.keys(seats).length > 0 ||
      Object.values(config.assignmentsByClass ?? {}).some(
        (s) => Object.keys(s).length > 0
      );
    return showConfirm(
      anySeats
        ? 'This replaces the furniture. Students in every class lose their seats.'
        : 'This replaces the furniture in the room.',
      { title, confirmLabel, variant: 'danger' }
    );
  };

  // Old seats point at the old pieces, so they stop showing; Undo brings both back.
  const replaceRoom = (
    next: FurnitureItem[],
    nextRoom: RoomSize,
    extra?: Partial<SeatingChartConfig>
  ) => {
    commitRoom(next, nextRoom, extra);
    setSelectedIds(new Set());
  };

  const applyLayout = async (
    req: Omit<RoomLayoutRequest, 'seats'> & { seats?: number }
  ) => {
    if (!(await confirmReplace('Use this layout', 'Replace'))) return;
    const built = buildRoomLayout({
      ...req,
      seats: req.seats ?? (students.length || 24),
    });
    const turned = orientLayout(built.furniture, built.room, frontSide);
    replaceRoom(turned.furniture, turned.room);
  };

  const setFrontSide = (side: RoomFrontSide) => patch({ frontSide: side });

  const clearRoom = async () => {
    const ok = await showConfirm(
      'This removes all furniture. Students in every class lose their seats.',
      { title: 'Clear room', confirmLabel: 'Clear', variant: 'danger' }
    );
    if (!ok) return;
    replaceRoom([], room);
  };

  const loadRoom = async (saved: {
    name: string;
    furniture: FurnitureItem[];
    room: RoomSize;
    frontSide?: RoomFrontSide;
  }) => {
    if (!(await confirmReplace(`Use ${saved.name}`, 'Use room'))) return;
    replaceRoom(
      saved.furniture.map((f) => ({ ...f, id: crypto.randomUUID() })),
      saved.room,
      { frontSide: saved.frontSide ?? 'top' }
    );
  };

  // --- seat actions ---
  const place = (studentId: string, seatId: string | null) =>
    writeSeats(placeStudent(seats, studentId, seatId, furniture));

  const rules = useMemo(
    () =>
      rulesForRoster(
        config.seatingRules,
        new Set(allStudents.map((s) => s.id))
      ),
    [config.seatingRules, allStudents]
  );

  const report = (result: SeatResult) => {
    const count = Object.keys(result.placed).length;
    const names = new Map(
      allStudents.map((s) => [s.id, `${s.first} ${s.last}`.trim()])
    );
    const broken = describeBreaks(
      result.broken,
      (id) => names.get(id) ?? 'a student'
    );
    const left =
      result.unplaced.length > 0
        ? ` ${result.unplaced.length} need a seat.`
        : '';
    addToast(
      broken
        ? `Seated ${count} students. ${broken}${left}`
        : `Seated ${count} students.${left}`,
      broken || left ? 'info' : 'success'
    );
  };

  const seatPieces = furniture.filter(isSeatPiece);

  const fillEmptySeats = () => {
    if (seatPieces.length === 0) {
      addToast('Add desks or tables first.', 'info');
      return;
    }
    if (unseated.length === 0) {
      addToast('Every student has a seat.', 'info');
      return;
    }
    const result = seatWithRules(
      seatPieces,
      unseated.map((s) => s.id),
      seats,
      rules,
      { capacity: seatCapacity, front: frontSide }
    );
    writeSeats({ ...seats, ...result.placed });
    report(result);
  };

  const shuffleAll = async () => {
    if (seatPieces.length === 0 || students.length === 0) {
      addToast('Add desks and select a class first.', 'info');
      return;
    }
    if (Object.keys(seats).length > 0) {
      const ok = await showConfirm('Give every student a new seat?', {
        title: 'Shuffle seats',
        confirmLabel: 'Shuffle',
      });
      if (!ok) return;
    }
    const shown = new Set(students.map((s) => s.id));
    const fixed = Object.fromEntries(
      Object.entries(seats).filter(([id]) => !shown.has(id))
    );
    const result = seatWithRules(
      seatPieces,
      students.map((s) => s.id),
      fixed,
      rules,
      { capacity: seatCapacity, front: frontSide }
    );
    writeSeats({ ...fixed, ...result.placed });
    report(result);
  };

  const clearSeats = async () => {
    const ok = await showConfirm('Take every student off their seat?', {
      title: 'Clear seats',
      confirmLabel: 'Clear',
      variant: 'danger',
    });
    if (!ok) return;
    patch({
      ...detachClassPlan(),
      ...seatsPatch(latest.current, rosterId, {}, members),
    });
  };

  // --- photos ---
  const savePhoto = async (studentId: string, image: Blob) => {
    const s = allStudents.find((x) => x.id === studentId);
    if (!s) return;
    try {
      await photos.save(s.photoKey, image, s.listName);
      addToast(`Photo added for ${s.first}.`, 'success');
    } catch (err) {
      addToast(
        err instanceof Error && err.message.startsWith('Connect')
          ? err.message
          : 'The photo could not be saved. Try again.',
        'error'
      );
    }
  };

  const removePhoto = async (studentId: string) => {
    const s = allStudents.find((x) => x.id === studentId);
    if (!s) return;
    await photos
      .remove(s.photoKey)
      .catch(() =>
        addToast('The photo could not be removed. Try again.', 'error')
      );
  };

  // --- present ---
  const randomTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(
    () => () => {
      if (randomTimer.current) clearInterval(randomTimer.current);
    },
    []
  );
  const pickRandom = () => {
    // One student, not one seat: at a shared table only that student lights up.
    const taken = Object.keys(seats);
    if (taken.length === 0) {
      addToast('Seat some students first.', 'info');
      return;
    }
    if (randomTimer.current) clearInterval(randomTimer.current);
    let n = 0;
    randomTimer.current = setInterval(() => {
      setPickedStudentId(taken[getRandomInt(taken.length)]);
      if (++n > 14 && randomTimer.current) {
        clearInterval(randomTimer.current);
        randomTimer.current = null;
      }
    }, 90);
  };

  const changeMode = (m: CanvasMode) => {
    setMode(m);
    setSelectedIds(new Set());
    setActiveStudentId(null);
    setPickedStudentId(null);
  };

  /** Other classes with seats on this chart, for printing every class. */
  const otherSeatedClasses = useMemo(() => {
    if (rosterMode !== 'class') return [];
    return Object.entries(config.assignmentsByClass ?? {})
      .filter(([id, s]) => id !== rosterId && Object.keys(s).length > 0)
      .map(([id]) => rosters.find((r) => r.id === id))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true })
      );
  }, [rosterMode, config.assignmentsByClass, rosterId, rosters]);

  /** Who sits where in another class, for its printed page. */
  const occupantsForClass = (id: string): Map<string, SeatOccupant[]> => {
    const r = rosters.find((x) => x.id === id);
    const map = new Map<string, SeatOccupant[]>();
    if (!r) return map;
    const byId = new Map(r.students.map((s) => [s.id, s]));
    const classSeats = liveSeats(seatsForClass(config, id, members), furniture);
    for (const [studentId, seatId] of Object.entries(classSeats)) {
      const s = byId.get(studentId);
      if (!s) continue;
      const key = photoKeyFor(s);
      const o: SeatOccupant = {
        id: s.id,
        first: s.firstName.trim(),
        last: s.lastName.trim(),
        photoKey: key,
        photoUrl: photos.urlFor(key),
      };
      const list = map.get(seatId);
      if (list) list.push(o);
      else map.set(seatId, [o]);
    }
    return map;
  };

  return {
    widget,
    config,
    otherSeatedClasses,
    occupantsForClass,
    patch,
    mode,
    setMode: changeMode,
    room,
    frontSide,
    setFrontSide,
    furniture,
    showPhotos,
    rosterMode,
    rosterId,
    roster,
    widgetRoster,
    noClass,
    groupsOn,
    students,
    allStudents,
    unseated,
    seats,
    occupantsBySeat,
    selectedIds,
    setSelectedIds,
    activeStudentId,
    setActiveStudentId,
    pickedStudentId,
    highlightSeatId: pickedStudentId ? (seats[pickedStudentId] ?? null) : null,
    photos,
    canUndo: hist.undo > 0,
    canRedo: hist.redo > 0,
    undo,
    redo,
    commitRoom,
    addPiece,
    deleteSelected,
    duplicateSelected,
    rotateSelected,
    nudgeSelected,
    align,
    distribute,
    updatePiece,
    setRoomSize,
    roomShape,
    setRoomShape,
    applyLayout,
    clearRoom,
    loadRoom,
    place,
    fillEmptySeats,
    shuffleAll,
    clearSeats,
    savePhoto,
    removePhoto,
    pickRandom,
    rules,
    addToast,
  };
}

export type SeatingEditor = ReturnType<typeof useSeatingEditor>;
