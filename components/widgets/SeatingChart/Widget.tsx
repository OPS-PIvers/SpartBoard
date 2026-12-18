import React, {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  useLayoutEffect,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import { rosterGroupMemberIds } from '@/utils/rosterGroups';
import { WidgetData, SeatingChartConfig, FurnitureItem } from '@/types';
import { LayoutGrid, LayoutTemplate } from 'lucide-react';
import {
  generateColumnsLayout,
  generateHorseshoeLayout,
  generatePodsLayout,
} from './seatingChartLayouts';
import { FurnitureItemRenderer } from './FurnitureItemRenderer';
import { SeatingChartToolbar } from './SeatingChartToolbar';
import { SeatingChartSidebar } from './SeatingChartSidebar';
import { detachPlan, getActivePlan } from './seatingPlans';
import { buildSeatingChartPrint } from './seatingChartPrint';
import { printHtmlDocument } from '@/utils/printHtmlDocument';
import { SeatingRulesModal } from './SeatingRulesModal';
import {
  describeBreaks,
  isSeat,
  rulesForRoster,
  seatWithRules,
  type SeatResult,
} from './seatingRules';
import {
  FURNITURE_TYPES,
  SETUP_SIDEBAR_W,
  TOOLBAR_H,
  MIN_CANVAS_DIM,
  EMPTY_ARRAY,
  DEFAULT_TEMPLATE_COLUMNS,
} from './constants';
import { useDialog } from '@/context/useDialog';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { shuffleArray, getRandomInt } from '@/utils/randomHelpers';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SeatingChartV2 } from './v2/SeatingChartV2';
import { ScalableWidget } from '@/components/common/ScalableWidget';

type DragPositions = Map<string, { x: number; y: number }>;

interface RubberBand {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const SeatingChartWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const v2 = useAuth().canAccessFeature('seating-chart-v2');
  if (v2) return <SeatingChartV2 widget={widget} />;
  return (
    <LegacyScaled>
      <SeatingChartV1 widget={widget} />
    </LegacyScaled>
  );
};

const LegacyScaled: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="h-full w-full">
      <ScalableWidget
        width={size.w || 600}
        height={size.h || 500}
        baseWidth={600}
        baseHeight={500}
        canSpread
      >
        {children}
      </ScalableWidget>
    </div>
  );
};

const SeatingChartV1: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { t } = useTranslation();
  const { updateWidget, addToast } = useDashboard();
  const { showConfirm } = useDialog();
  const plansFlag = useAuth().canAccessFeature('seating-chart-plans');
  const config = widget.config as SeatingChartConfig;
  const legacyTemplateRows = (
    config as SeatingChartConfig & { templateRows?: number }
  ).templateRows;
  const {
    furniture = [],
    assignments = {},
    gridSize = 20,
    rosterMode = 'class',
    template = 'freeform',
    templateColumns = legacyTemplateRows ?? DEFAULT_TEMPLATE_COLUMNS,
  } = config;
  const plansEnabled = plansFlag && rosterMode === 'class';

  const [mode, setMode] = useState<'setup' | 'assign' | 'interact'>('interact');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [selectedStudent, setSelectedStudent] = useState<string | null>(null);

  const [dragState, setDragState] = useState<DragPositions | null>(null);

  const [resizeState, setResizeState] = useState<{
    id: string;
    width: number;
    height: number;
  } | null>(null);

  const [rulesOpen, setRulesOpen] = useState(false);

  const [randomHighlight, setRandomHighlight] = useState<string | null>(null);

  const [rubberBand, setRubberBand] = useState<RubberBand | null>(null);

  const [localTemplateColumns, setLocalTemplateColumns] = useState(
    String(templateColumns)
  );
  const [prevTemplateColumns, setPrevTemplateColumns] =
    useState(templateColumns);

  if (templateColumns !== prevTemplateColumns) {
    setPrevTemplateColumns(templateColumns);
    setLocalTemplateColumns(String(templateColumns));
  }

  const migrationDoneRef = useRef(false);

  const canvasRef = useRef<HTMLDivElement>(null);
  const animationIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );

  const suppressNextClickRef = useRef(false);

  const suppressNextCanvasClickRef = useRef(false);

  useEffect(() => {
    return () => {
      if (animationIntervalRef.current) {
        clearInterval(animationIntervalRef.current);
      }
    };
  }, []);

  const widgetRoster = useWidgetRoster(widget, { stamp: true });
  const activeRoster = widgetRoster.roster ?? undefined;
  const noClass = rosterMode === 'class' && !activeRoster;

  const rosterGroupsEnabled = useRosterGroupsGate();

  const allStudents = useMemo((): { id: string; label: string }[] => {
    if (rosterMode === 'class' && activeRoster) {
      return activeRoster.students.map((s) => ({
        id: s.id,
        label: `${s.firstName} ${s.lastName}`.trim(),
      }));
    }
    if (rosterMode === 'custom' && config.names) {
      return config.names
        .split('\n')
        .map((n) => n.trim())
        .filter((n) => n !== '')
        .map((n) => ({ id: n, label: n }));
    }
    return [];
  }, [activeRoster, rosterMode, config.names]);

  const poolIds = useMemo(
    () =>
      rosterGroupMemberIds(
        activeRoster,
        config.rosterPoolGroupId,
        rosterGroupsEnabled
      ),
    [activeRoster, config.rosterPoolGroupId, rosterGroupsEnabled]
  );

  const students = useMemo(
    () =>
      poolIds ? allStudents.filter((s) => poolIds.has(s.id)) : allStudents,
    [allStudents, poolIds]
  );

  const studentLabelById = useMemo(
    () => new Map(students.map((s) => [s.id, s.label])),
    [students]
  );

  const handleSelectPoolGroup = useCallback(
    (groupId: string | null) => {
      updateWidget(widget.id, {
        config: { ...config, rosterPoolGroupId: groupId },
      });
    },
    [widget.id, config, updateWidget]
  );

  const unassignedStudents = useMemo(() => {
    const assignedIds = new Set(Object.keys(assignments));
    return students.filter((s) => !assignedIds.has(s.id));
  }, [assignments, students]);

  const rules = useMemo(
    () =>
      rulesForRoster(
        config.seatingRules,
        new Set(allStudents.map((s) => s.id))
      ),
    [config.seatingRules, allStudents]
  );

  useEffect(() => {
    if (migrationDoneRef.current) return;
    if (rosterMode !== 'class' || allStudents.length === 0) return;
    const assignmentKeys = Object.keys(assignments);
    if (assignmentKeys.length === 0) return;

    const studentIds = new Set(allStudents.map((s) => s.id));
    const hasLegacyKeys = assignmentKeys.some((key) => !studentIds.has(key));
    if (!hasLegacyKeys) return;

    migrationDoneRef.current = true;
    const nameToId = new Map(allStudents.map((s) => [s.label, s.id]));
    const migrated: Record<string, string> = {};
    const unmappedLegacyKeys: string[] = [];

    for (const [key, furnitureId] of Object.entries(assignments)) {
      if (studentIds.has(key)) {
        migrated[key] = furnitureId;
        continue;
      }
      const resolvedId = nameToId.get(key);
      if (resolvedId) {
        migrated[resolvedId] = furnitureId;
      } else {
        migrated[key] = furnitureId;
        unmappedLegacyKeys.push(key);
      }
    }

    if (unmappedLegacyKeys.length > 0) {
      console.warn(
        'SeatingChartWidget: Unable to migrate some legacy seating assignments to student IDs.',
        {
          widgetId: widget.id,
          unmappedLegacyKeys,
        }
      );
    }
    updateWidget(widget.id, { config: { ...config, assignments: migrated } });
  }, [rosterMode, allStudents, assignments, config, updateWidget, widget.id]);

  const assignedStudentsByFurnitureId = useMemo(() => {
    const map = new Map<string, { id: string; label: string }[]>();
    Object.entries(assignments).forEach(([studentId, furnitureId]) => {
      const label = studentLabelById.get(studentId);
      if (label === undefined) return;
      const list = map.get(furnitureId);
      if (list) {
        list.push({ id: studentId, label });
      } else {
        map.set(furnitureId, [{ id: studentId, label }]);
      }
    });
    return map;
  }, [assignments, studentLabelById]);

  const latestRef = useRef<{
    config: SeatingChartConfig;
    furniture: FurnitureItem[];
    assignments: Record<string, string>;
    mode: 'setup' | 'assign' | 'interact';
    selectedIds: Set<string>;
    selectedStudent: string | null;
    studentLabelById: Map<string, string>;
  }>({
    config,
    furniture,
    assignments,
    mode,
    selectedIds,
    selectedStudent,
    studentLabelById,
  });

  useLayoutEffect(() => {
    latestRef.current.config = config;
    latestRef.current.furniture = furniture;
    latestRef.current.assignments = assignments;
    latestRef.current.mode = mode;
    latestRef.current.selectedIds = selectedIds;
    latestRef.current.selectedStudent = selectedStudent;
    latestRef.current.studentLabelById = studentLabelById;
  });

  const getCanvasScale = useCallback((): number => {
    const el = canvasRef.current;
    if (!el || el.offsetWidth === 0) return 1;
    return el.getBoundingClientRect().width / el.offsetWidth;
  }, []);

  const getCanvasCoords = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const el = canvasRef.current;
      if (!el) return { x: clientX, y: clientY };
      const rect = el.getBoundingClientRect();
      const scale = el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
      return {
        x: (clientX - rect.left) / scale,
        y: (clientY - rect.top) / scale,
      };
    },
    []
  );

  const addFurniture = (type: FurnitureItem['type']) => {
    const def = FURNITURE_TYPES.find((t) => t.type === type);
    if (!def) return;

    const newItem: FurnitureItem = {
      id: crypto.randomUUID(),
      type,
      x: widget.w / 2 - def.w / 2,
      y: widget.h / 2 - def.h / 2,
      width: def.w,
      height: def.h,
      rotation: 0,
    };

    updateWidget(widget.id, {
      config: { ...config, furniture: [...furniture, newItem] },
    });
    setSelectedIds(new Set([newItem.id]));
  };

  const clearAllFurniture = async () => {
    const confirmed = await showConfirm(
      'Are you sure you want to remove all furniture and assignments?',
      { title: 'Clear Furniture', variant: 'danger', confirmLabel: 'Clear All' }
    );
    if (confirmed) {
      updateWidget(widget.id, {
        config: {
          ...latestRef.current.config,
          ...detachPlan(latestRef.current.config),
          furniture: [],
          assignments: {},
        },
      });
      setSelectedIds(new Set());
    }
  };

  const handleRotate = useCallback(
    (id: string, delta: number) => {
      const { furniture: curFurniture, config: curConfig } = latestRef.current;
      const next = curFurniture.map((f) =>
        f.id === id ? { ...f, rotation: (f.rotation + delta + 360) % 360 } : f
      );
      updateWidget(widget.id, {
        config: { ...curConfig, furniture: next },
      });
    },
    [widget.id, updateWidget]
  );

  const duplicateFurniture = useCallback(
    (id: string) => {
      const { furniture: curFurniture, config: curConfig } = latestRef.current;
      const item = curFurniture.find((f) => f.id === id);
      if (!item) return;

      const newItem: FurnitureItem = {
        ...item,
        id: crypto.randomUUID(),
        x: Math.round((item.x + 20) / gridSize) * gridSize,
        y: Math.round((item.y + 20) / gridSize) * gridSize,
      };

      updateWidget(widget.id, {
        config: { ...curConfig, furniture: [...curFurniture, newItem] },
      });
      setSelectedIds(new Set([newItem.id]));
    },
    [gridSize, widget.id, updateWidget]
  );

  const removeFurniture = useCallback(
    (id: string) => {
      const {
        furniture: curFurniture,
        assignments: curAssignments,
        config: curConfig,
      } = latestRef.current;
      const next = curFurniture.filter((f) => f.id !== id);
      const nextAssignments = { ...curAssignments };
      Object.entries(curAssignments).forEach(([student, furnId]) => {
        if (furnId === id) delete nextAssignments[student];
      });
      updateWidget(widget.id, {
        config: { ...curConfig, furniture: next, assignments: nextAssignments },
      });
      setSelectedIds(new Set());
    },
    [widget.id, updateWidget]
  );

  const rotateSelected = (delta: number) => {
    const next = furniture.map((f) =>
      selectedIds.has(f.id)
        ? { ...f, rotation: (f.rotation + delta + 360) % 360 }
        : f
    );
    updateWidget(widget.id, { config: { ...config, furniture: next } });
  };

  const deleteSelected = () => {
    const next = furniture.filter((f) => !selectedIds.has(f.id));
    const nextAssignments = { ...assignments };
    Object.entries(assignments).forEach(([student, furnId]) => {
      if (selectedIds.has(furnId)) delete nextAssignments[student];
    });
    updateWidget(widget.id, {
      config: { ...config, furniture: next, assignments: nextAssignments },
    });
    setSelectedIds(new Set());
  };

  const applyTemplate = () => {
    const numStudents = students.length;

    if (numStudents === 0 && template !== 'horseshoe') {
      addToast(
        'No students found. Set a class or custom roster first.',
        'error'
      );
      return;
    }

    const canvasEl = canvasRef.current;
    const rawCanvasW = canvasEl
      ? canvasEl.offsetWidth
      : widget.w - SETUP_SIDEBAR_W;
    const rawCanvasH = canvasEl ? canvasEl.offsetHeight : widget.h - TOOLBAR_H;
    const canvasW = Math.max(MIN_CANVAS_DIM, rawCanvasW);
    const canvasH = Math.max(MIN_CANVAS_DIM, rawCanvasH);

    let newFurniture: FurnitureItem[] = [];

    if (template === 'rows') {
      const cols = Math.max(1, templateColumns);
      newFurniture = generateColumnsLayout(
        numStudents,
        cols,
        canvasW,
        canvasH,
        gridSize
      );
    } else if (template === 'horseshoe') {
      newFurniture = generateHorseshoeLayout(
        numStudents,
        canvasW,
        canvasH,
        gridSize
      );
    } else if (template === 'pods') {
      newFurniture = generatePodsLayout(
        numStudents,
        canvasW,
        canvasH,
        gridSize
      );
    }

    updateWidget(widget.id, {
      config: {
        ...config,
        ...detachPlan(config),
        furniture: newFurniture,
        assignments: {},
      },
    });
    setSelectedIds(new Set());
    addToast(
      `Applied ${template} layout with ${newFurniture.length} desks.`,
      'success'
    );
  };

  const handleStudentClick = (studentId: string) => {
    if (mode !== 'assign') return;
    setSelectedStudent(selectedStudent === studentId ? null : studentId);
  };

  const handleFurnitureClick = useCallback(
    (furnitureId: string) => {
      const {
        mode: curMode,
        selectedStudent: curSelectedStudent,
        studentLabelById: curStudentLabelById,
        config: curConfig,
        assignments: curAssignments,
      } = latestRef.current;

      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }

      if (curMode === 'setup') {
        setSelectedIds(new Set([furnitureId]));
        return;
      }
      if (curMode === 'assign' && curSelectedStudent) {
        updateWidget(widget.id, {
          config: {
            ...curConfig,
            assignments: {
              ...curAssignments,
              [curSelectedStudent]: furnitureId,
            },
          },
        });
        setSelectedStudent(null);
        addToast(
          `Assigned ${curStudentLabelById.get(curSelectedStudent) ?? curSelectedStudent}`,
          'success'
        );
      }
    },
    [widget.id, updateWidget, addToast]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent, id: string) => {
      const {
        mode: curMode,
        selectedIds: curSelectedIds,
        furniture: curFurniture,
      } = latestRef.current;

      if (curMode !== 'setup') return;
      e.stopPropagation();
      e.preventDefault();

      if (e.ctrlKey || e.metaKey) {
        suppressNextClickRef.current = true;
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        return;
      }

      const idsForDrag: Set<string> = curSelectedIds.has(id)
        ? new Set(curSelectedIds)
        : new Set([id]);

      if (!curSelectedIds.has(id)) {
        setSelectedIds(new Set([id]));
      }

      const startX = e.clientX;
      const startY = e.clientY;
      const canvasScale = getCanvasScale();

      const origPositions = new Map<string, { x: number; y: number }>();
      curFurniture.forEach((item) => {
        if (idsForDrag.has(item.id)) {
          origPositions.set(item.id, { x: item.x, y: item.y });
        }
      });

      const currentPositions = new Map(origPositions);
      setDragState(new Map(origPositions));

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const dx = (moveEvent.clientX - startX) / canvasScale;
        const dy = (moveEvent.clientY - startY) / canvasScale;

        for (const [selId, orig] of origPositions) {
          currentPositions.set(selId, {
            x: Math.round((orig.x + dx) / gridSize) * gridSize,
            y: Math.round((orig.y + dy) / gridSize) * gridSize,
          });
        }
        setDragState(new Map(currentPositions));
      };

      const handlePointerUp = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);

        const { furniture: upFurniture, config: upConfig } = latestRef.current;

        const next = upFurniture.map((f) => {
          const pos = currentPositions.get(f.id);
          return pos ? { ...f, ...pos } : f;
        });
        updateWidget(widget.id, { config: { ...upConfig, furniture: next } });
        setDragState(null);
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
    },
    [getCanvasScale, gridSize, widget.id, updateWidget]
  );

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (mode !== 'setup') return;
    e.stopPropagation();

    const isCtrl = e.ctrlKey || e.metaKey;
    if (e.button !== 0) return;

    const start = getCanvasCoords(e.clientX, e.clientY);
    let cur = { ...start };
    let hasMoved = false;

    const handleMove = (mv: PointerEvent) => {
      cur = getCanvasCoords(mv.clientX, mv.clientY);
      const dx = Math.abs(cur.x - start.x);
      const dy = Math.abs(cur.y - start.y);
      if (dx > 4 || dy > 4) {
        hasMoved = true;
        setRubberBand({ x1: start.x, y1: start.y, x2: cur.x, y2: cur.y });
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      setRubberBand(null);

      if (!hasMoved) return;

      suppressNextCanvasClickRef.current = true;

      const rx1 = Math.min(start.x, cur.x);
      const ry1 = Math.min(start.y, cur.y);
      const rx2 = Math.max(start.x, cur.x);
      const ry2 = Math.max(start.y, cur.y);

      const hit = new Set<string>();
      for (const item of furniture) {
        const cx = item.x + item.width / 2;
        const cy = item.y + item.height / 2;
        if (cx >= rx1 && cx <= rx2 && cy >= ry1 && cy <= ry2) {
          hit.add(item.id);
        }
      }

      if (isCtrl) {
        setSelectedIds((prev) => new Set([...prev, ...hit]));
      } else {
        setSelectedIds(hit);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const handleCanvasClick = (e: React.MouseEvent) => {
    if (suppressNextCanvasClickRef.current) {
      suppressNextCanvasClickRef.current = false;
      return;
    }
    if (!e.ctrlKey && !e.metaKey) {
      setSelectedIds(new Set());
    }
  };

  const handleResizeStart = useCallback(
    (e: React.PointerEvent, id: string) => {
      e.preventDefault();
      e.stopPropagation();
      const { furniture: curFurniture } = latestRef.current;
      const item = curFurniture.find((f) => f.id === id);
      if (!item) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const startW = item.width;
      const startH = item.height;
      const currentSize = { w: startW, h: startH };

      const canvasScale = getCanvasScale();

      setResizeState({ id, width: startW, height: startH });

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const dx = (moveEvent.clientX - startX) / canvasScale;
        const dy = (moveEvent.clientY - startY) / canvasScale;

        let newW = Math.round((startW + dx) / gridSize) * gridSize;
        let newH = Math.round((startH + dy) / gridSize) * gridSize;

        if (newW < gridSize) newW = gridSize;
        if (newH < gridSize) newH = gridSize;

        currentSize.w = newW;
        currentSize.h = newH;
        setResizeState({ id, width: newW, height: newH });
      };

      const handlePointerUp = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);

        const { furniture: upFurniture, config: upConfig } = latestRef.current;
        const next = upFurniture.map((f) =>
          f.id === id
            ? { ...f, width: currentSize.w, height: currentSize.h }
            : f
        );
        updateWidget(widget.id, {
          config: { ...upConfig, furniture: next },
        });

        setResizeState(null);
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
    },
    [getCanvasScale, gridSize, widget.id, updateWidget]
  );

  const handleStudentDrop = useCallback(
    (e: React.DragEvent, furnitureId: string) => {
      e.preventDefault();
      e.stopPropagation();
      const {
        mode: curMode,
        assignments: curAssignments,
        config: curConfig,
      } = latestRef.current;

      if (curMode !== 'assign') return;

      const studentId = e.dataTransfer.getData('studentId');
      if (!studentId) return;

      if (curAssignments[studentId] === furnitureId) return;

      updateWidget(widget.id, {
        config: {
          ...curConfig,
          assignments: { ...curAssignments, [studentId]: furnitureId },
        },
      });
    },
    [widget.id, updateWidget]
  );

  const handleRemoveAssignment = useCallback(
    (studentId: string) => {
      const { assignments: curAssignments, config: curConfig } =
        latestRef.current;
      const next = { ...curAssignments };
      delete next[studentId];
      updateWidget(widget.id, { config: { ...curConfig, assignments: next } });
    },
    [widget.id, updateWidget]
  );

  const reportSeating = (result: SeatResult) => {
    const count = Object.keys(result.placed).length;
    const allLabels = new Map(allStudents.map((s) => [s.id, s.label]));
    const broken = describeBreaks(
      result.broken,
      (id) => allLabels.get(id) ?? 'a student not shown'
    );
    const left =
      result.unplaced.length > 0
        ? ` ${result.unplaced.length} still need spots.`
        : '';
    if (broken) {
      addToast(`Seated ${count} students. ${broken}${left}`, 'info');
    } else if (left) {
      addToast(`Assigned ${count} students.${left}`, 'info');
    } else {
      addToast(`Randomly assigned ${count} students!`, 'success');
    }
  };

  const addAllWithRules = () => {
    const seats = furniture.filter(isSeat);
    if (seats.length === 0) {
      addToast('No desks or tables available!', 'error');
      return;
    }
    if (noClass) {
      addToast('Select a class first.', 'info');
      return;
    }
    if (unassignedStudents.length === 0) {
      addToast('All students are already assigned!', 'info');
      return;
    }
    const occupied = new Set(Object.values(assignments));
    if (seats.every((f) => occupied.has(f.id))) {
      addToast('No empty spots available!', 'error');
      return;
    }
    const latest = latestRef.current.config;
    const current = latest.assignments ?? {};
    const result = seatWithRules(
      seats,
      unassignedStudents.map((s) => s.id),
      current,
      rules
    );
    updateWidget(widget.id, {
      config: { ...latest, assignments: { ...current, ...result.placed } },
    });
    reportSeating(result);
  };

  const reshuffle = async () => {
    const seats = furniture.filter(isSeat);
    if (seats.length === 0) {
      addToast('No desks or tables available!', 'error');
      return;
    }
    if (students.length === 0) {
      addToast(
        'No students found. Set a class or custom roster first.',
        'error'
      );
      return;
    }
    const ok = await showConfirm('Give every student a new random seat?', {
      title: 'Reshuffle seats',
      confirmLabel: 'Reshuffle',
    });
    if (!ok) return;
    const latest = latestRef.current.config;
    const latestSeats = (latest.furniture ?? []).filter(isSeat);
    const shown = new Set(students.map((s) => s.id));
    const fixed = Object.fromEntries(
      Object.entries(latest.assignments ?? {}).filter(([id]) => !shown.has(id))
    );
    const result = seatWithRules(
      latestSeats,
      students.map((s) => s.id),
      fixed,
      rules
    );
    updateWidget(widget.id, {
      config: { ...latest, assignments: { ...fixed, ...result.placed } },
    });
    reportSeating(result);
  };

  const printChart = () => {
    const namesBySeat = new Map(
      [...assignedStudentsByFurnitureId].map(([seatId, list]) => [
        seatId,
        list.map((s) => s.label),
      ])
    );
    const customTitle = widget.customTitle?.trim();
    try {
      printHtmlDocument(
        buildSeatingChartPrint({
          title:
            customTitle === undefined || customTitle === ''
              ? 'Seating Chart'
              : customTitle,
          planName: getActivePlan(config)?.name,
          className: activeRoster?.name,
          date: new Date(),
          furniture,
          namesBySeat,
        })
      );
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Printing failed.',
        'error'
      );
    }
  };

  const addAllRandomly = () => {
    if (plansEnabled) {
      addAllWithRules();
      return;
    }
    const targetFurniture = furniture.filter(
      (f) => f.type === 'desk' || f.type.startsWith('table')
    );

    if (targetFurniture.length === 0) {
      addToast('No desks or tables available!', 'error');
      return;
    }

    if (noClass) {
      addToast('Select a class first.', 'info');
      return;
    }
    const unassigned = [...unassignedStudents];
    if (unassigned.length === 0) {
      addToast('All students are already assigned!', 'info');
      return;
    }
    const shuffledUnassigned = shuffleArray(unassigned);

    const occupiedIds = new Set(Object.values(assignments));
    const emptySpotsBase = targetFurniture
      .filter((f) => !occupiedIds.has(f.id))
      .map((f) => f.id);

    if (emptySpotsBase.length === 0) {
      addToast('No empty spots available!', 'error');
      return;
    }
    const emptySpots = shuffleArray(emptySpotsBase);

    const nextAssignments = { ...assignments };
    let count = 0;
    while (shuffledUnassigned.length > 0 && emptySpots.length > 0) {
      const student = shuffledUnassigned.pop();
      const spotId = emptySpots.pop();
      if (student && spotId) {
        nextAssignments[student.id] = spotId;
        count++;
      }
    }

    updateWidget(widget.id, {
      config: { ...config, assignments: nextAssignments },
    });

    if (unassigned.length > 0) {
      addToast(
        `Assigned ${count} students. ${unassigned.length} still need spots.`,
        'info'
      );
    } else {
      addToast(`Randomly assigned ${count} students!`, 'success');
    }
  };

  const pickRandom = () => {
    if (animationIntervalRef.current) {
      clearInterval(animationIntervalRef.current);
      animationIntervalRef.current = null;
    }

    const occupiedFurnitureIds = Object.values(assignments);
    if (occupiedFurnitureIds.length === 0) {
      addToast('No students assigned to seats!', 'info');
      return;
    }

    const uniqueIds = [...new Set(occupiedFurnitureIds)];

    let count = 0;
    const max = 15;
    animationIntervalRef.current = setInterval(() => {
      const rnd = uniqueIds[getRandomInt(uniqueIds.length)];
      setRandomHighlight(rnd);
      count++;
      if (count > max) {
        if (animationIntervalRef.current) {
          clearInterval(animationIntervalRef.current);
          animationIntervalRef.current = null;
        }
        const winner = uniqueIds[getRandomInt(uniqueIds.length)];
        setRandomHighlight(winner);
      }
    }, 100);
  };

  const studentCount = students.length;
  const multiSelected = selectedIds.size > 1;

  const rbStyle = rubberBand
    ? {
        left: Math.min(rubberBand.x1, rubberBand.x2),
        top: Math.min(rubberBand.y1, rubberBand.y2),
        width: Math.abs(rubberBand.x2 - rubberBand.x1),
        height: Math.abs(rubberBand.y2 - rubberBand.y1),
      }
    : null;

  return (
    <div className="h-full flex flex-col">
      <SeatingChartToolbar
        widgetId={widget.id}
        mode={mode}
        setMode={setMode}
        pickRandom={pickRandom}
        // eslint-disable-next-line react-hooks/refs -- existing render-time read of the picking interval
        isPickingRandom={!!animationIntervalRef.current}
        multiSelected={multiSelected}
        selectedCount={selectedIds.size}
        rotateSelected={rotateSelected}
        deleteSelected={deleteSelected}
        rosterMode={rosterMode}
        classSelection={{
          rosterId: widgetRoster.rosterId,
          onSelectRoster: (id: string) => widgetRoster.selectRoster(id),
        }}
        {...(rosterGroupsEnabled
          ? {
              groupSelection: {
                selectedGroupId: config.rosterPoolGroupId ?? null,
                onSelectGroup: handleSelectPoolGroup,
              },
            }
          : {})}
      />

      <div className="flex-1 flex overflow-hidden">
        <SeatingChartSidebar
          mode={mode}
          widgetId={widget.id}
          config={config}
          updateWidget={updateWidget}
          template={template}
          localTemplateColumns={localTemplateColumns}
          setLocalTemplateColumns={setLocalTemplateColumns}
          studentCount={studentCount}
          applyTemplate={applyTemplate}
          addFurniture={addFurniture}
          clearAllFurniture={clearAllFurniture}
          unassignedStudents={unassignedStudents}
          noClass={noClass}
          addAllRandomly={addAllRandomly}
          handleStudentClick={handleStudentClick}
          selectedStudent={selectedStudent}
          {...(plansEnabled
            ? {
                plans: {
                  onChange: (patch) =>
                    updateWidget(widget.id, {
                      config: { ...latestRef.current.config, ...patch },
                    }),
                  addToast,
                  print: printChart,
                },
                rules: {
                  count:
                    (rules.keepApart?.length ?? 0) +
                    (rules.frontSeat?.length ?? 0),
                  open: () => setRulesOpen(true),
                  reshuffle: () => void reshuffle(),
                },
              }
            : {})}
        />
        {plansEnabled && (
          <SeatingRulesModal
            widgetId={widget.id}
            isOpen={rulesOpen}
            onClose={() => setRulesOpen(false)}
            students={allStudents}
            rules={config.seatingRules ?? {}}
            onChange={(next) =>
              updateWidget(widget.id, {
                config: { ...latestRef.current.config, seatingRules: next },
              })
            }
          />
        )}

        {/* Canvas */}
        <div
          ref={canvasRef}
          data-no-drag="true"
          className="flex-1 relative bg-white/90 overflow-hidden"
          onPointerDown={handleCanvasPointerDown}
          onClick={handleCanvasClick}
          onDragOver={(e) => {
            if (mode === 'assign') {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }
          }}
          onDrop={(e) => {
            if (mode !== 'assign') return;
            e.preventDefault();
            e.stopPropagation();
            const studentId = e.dataTransfer.getData('studentId');
            if (studentId) {
              handleRemoveAssignment(studentId);
            }
          }}
          style={{
            backgroundImage:
              mode === 'setup'
                ? 'radial-gradient(rgba(203, 213, 225, 0.4) 1px, transparent 1px)'
                : 'none',
            backgroundSize: `${gridSize}px ${gridSize}px`,
            cursor: mode === 'setup' ? 'crosshair' : 'default',
          }}
        >
          {/* Rubber-band selection rectangle */}
          {rbStyle && (
            <div
              className="absolute pointer-events-none z-20 border-2 border-indigo-500 bg-indigo-500/10 rounded-sm"
              style={rbStyle}
            />
          )}

          {furniture.map((item) => {
            const dragPos = dragState?.get(item.id);
            const resizeSize =
              resizeState?.id === item.id ? resizeState : undefined;
            const assignedStudents =
              assignedStudentsByFurnitureId.get(item.id) ?? EMPTY_ARRAY;
            const isSelected = selectedIds.has(item.id) && mode === 'setup';
            const isSingleSelected = isSelected && selectedIds.size === 1;

            return (
              <FurnitureItemRenderer
                key={item.id}
                widgetId={widget.id}
                item={item}
                mode={mode}
                isSelected={isSelected}
                isSingleSelected={isSingleSelected}
                isHighlighted={randomHighlight === item.id}
                dragPos={dragPos}
                resizeSize={resizeSize}
                assignedStudents={assignedStudents}
                onPointerDown={handlePointerDown}
                onClick={handleFurnitureClick}
                onStudentDrop={handleStudentDrop}
                onResizeStart={handleResizeStart}
                onRotate={handleRotate}
                onDuplicate={duplicateFurniture}
                onRemove={removeFurniture}
                onRemoveAssignment={handleRemoveAssignment}
              />
            );
          })}

          {furniture.length === 0 && mode !== 'setup' && (
            <div
              data-testid="seating-chart-empty-assign"
              className="absolute inset-0 pointer-events-none"
            >
              <ScaledEmptyState
                icon={LayoutGrid}
                title={t('widgets.seatingChart.emptyStateAssignTitle', {
                  defaultValue: 'Empty Classroom',
                })}
                subtitle={t('widgets.seatingChart.emptyStateAssignSubtitle', {
                  defaultValue: 'Switch to "Setup" to arrange furniture.',
                })}
              />
            </div>
          )}

          {furniture.length === 0 && mode === 'setup' && (
            <div
              data-testid="seating-chart-empty-setup"
              className="absolute inset-0 pointer-events-none"
            >
              <ScaledEmptyState
                icon={LayoutTemplate}
                title={t('widgets.seatingChart.emptyStateSetupTitle', {
                  defaultValue: 'No Furniture',
                })}
                subtitle={
                  template === 'freeform'
                    ? t('widgets.seatingChart.emptyStateFreeform', {
                        defaultValue: 'Add furniture from the sidebar.',
                      })
                    : t('widgets.seatingChart.emptyStateTemplate', {
                        defaultValue: 'Pick a template and click Apply Layout.',
                      })
                }
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
