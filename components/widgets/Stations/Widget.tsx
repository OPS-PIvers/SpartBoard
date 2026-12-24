import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  MouseSensor,
  TouchSensor,
  defaultDropAnimationSideEffects,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { snapCenterToCursor } from '@dnd-kit/modifiers';
import { LayoutGrid, RefreshCw, RotateCcw, Shuffle, Users } from 'lucide-react';
import { StationsConfig, WidgetData } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import { useBoardTriggerClaim } from '@/hooks/useBoardTriggerClaim';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import { ActiveClassChip } from '@/components/common/ActiveClassChip';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { AbsentButton } from '@/components/common/AbsentButton';
import { Button } from '@/components/common/Button';
import { getLocalIsoDate } from '@/utils/localDate';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { DraggableStudent } from '@/components/widgets/LunchCount/components/DraggableStudent';
import { DroppableZone } from '@/components/widgets/LunchCount/components/DroppableZone';
import { beginWidgetDrag, endWidgetDrag } from '@/utils/widgetDragFlag';
import { getFontClass, hexToRgba } from '@/utils/styles';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { StationCard } from './components/StationCard';
import { useStationsFaceEdit } from './useStationsFaceEdit';
import { studentChipClass, studentChipStyle } from './components/studentChip';
import {
  rotateAssignments,
  shuffleStudentsIntoStations,
  type ShuffleConstraints,
  resetAllAssignments,
  resetStation,
} from './hooks/stationsActions';
import { tourAttr } from '@/config/tourAnchors';
import { reportHandAction } from '@/utils/connectionSignals';
import { hasConnectionTab } from '@/components/connections/connectionSummary';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { SectionLabel } from '@/components/common/SectionLabel';

const UNASSIGNED_DROP_ID = 'stations:unassigned';
const STATION_DROP_PREFIX = 'station:';

export const StationsWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget, addToast, rosters, activeDashboard } = useDashboard();
  const rosterGroupsEnabled = useRosterGroupsGate();
  const connectionsOn = useConnectionsEnabled();
  const showsConnectionTab =
    connectionsOn &&
    !!activeDashboard &&
    hasConnectionTab(
      activeDashboard.connections,
      activeDashboard.widgets,
      widget.id
    );
  const config = widget.config as StationsConfig;
  const face = useStationsFaceEdit(widget);
  const stations = useMemo(() => config.stations ?? [], [config.stations]);
  const assignments = useMemo(
    () => config.assignments ?? {},
    [config.assignments]
  );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 10 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    })
  );

  const [activeId, setActiveId] = useState<string | null>(null);

  const orderedStations = useMemo(
    () => [...stations].sort((a, b) => a.order - b.order),
    [stations]
  );

  const widgetRoster = useWidgetRoster(widget, { stamp: true });
  const currentRoster =
    config.rosterMode === 'custom' ? null : widgetRoster.roster;

  const activeRoster = useMemo((): { id: string; name: string }[] => {
    if (config.rosterMode === 'custom') {
      return (config.customRoster ?? []).map((name) => ({ id: name, name }));
    }
    if (!currentRoster) return [];

    const today = getLocalIsoDate();
    const absentIds =
      currentRoster.absent?.date === today
        ? new Set(currentRoster.absent.studentIds)
        : new Set<string>();

    const pool = rosterGroupsEnabled
      ? currentRoster.groups?.find((g) => g.id === config.rosterPoolGroupId)
      : undefined;
    const inPool = pool ? new Set(pool.studentIds) : null;

    return currentRoster.students
      .filter((s) => !absentIds.has(s.id) && (!inPool || inPool.has(s.id)))
      .map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`.trim() }));
  }, [
    config.rosterMode,
    config.customRoster,
    config.rosterPoolGroupId,
    currentRoster,
    rosterGroupsEnabled,
  ]);

  const grouped = useMemo(() => {
    const byStation: Record<string, { id: string; name: string }[]> = {};
    for (const station of orderedStations) byStation[station.id] = [];
    const unassigned: { id: string; name: string }[] = [];
    for (const student of activeRoster) {
      const value =
        student.id in assignments
          ? assignments[student.id]
          : assignments[student.name];
      if (value && byStation[value]) {
        byStation[value].push(student);
      } else {
        unassigned.push(student);
      }
    }
    return { byStation, unassigned };
  }, [orderedStations, activeRoster, assignments]);

  const coalesceLegacyKeys = useCallback(
    (raw: Record<string, string | null>): Record<string, string | null> => {
      const next = { ...raw };
      for (const student of activeRoster) {
        if (student.id === student.name) continue;
        if (!(student.name in next)) continue;
        if (!(student.id in next)) next[student.id] = next[student.name];
        delete next[student.name];
      }
      return next;
    },
    [activeRoster]
  );

  const persistAssignments = useCallback(
    (next: Record<string, string | null>) => {
      updateWidget(widget.id, {
        config: { ...config, assignments: coalesceLegacyKeys(next) },
      });
    },
    [widget.id, config, updateWidget, coalesceLegacyKeys]
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    beginWidgetDrag();
    setActiveId(event.active.id as string);
  }, []);

  const handleDragCancel = useCallback(() => {
    endWidgetDrag();
    setActiveId(null);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      endWidgetDrag();
      setActiveId(null);
      const { active, over } = event;
      if (!over) return;
      const studentId = String(active.id);
      const legacyName = activeRoster.find((s) => s.id === studentId)?.name;
      const currentAssignment =
        studentId in assignments
          ? assignments[studentId]
          : legacyName
            ? assignments[legacyName]
            : undefined;
      const overId = String(over.id);

      if (overId === UNASSIGNED_DROP_ID) {
        const next = { ...assignments, [studentId]: null };
        persistAssignments(next);
        return;
      }
      if (overId.startsWith(STATION_DROP_PREFIX)) {
        const stationId = overId.slice(STATION_DROP_PREFIX.length);
        const station = orderedStations.find((s) => s.id === stationId);
        if (!station) return;
        if (currentAssignment === stationId) return;
        if (
          station.maxStudents != null &&
          (grouped.byStation[stationId]?.length ?? 0) >= station.maxStudents
        ) {
          addToast(`${station.title || 'Station'} is full.`, 'info');
          return;
        }
        const next = { ...assignments, [studentId]: stationId };
        persistAssignments(next);
      }
    },
    [
      assignments,
      activeRoster,
      orderedStations,
      grouped,
      persistAssignments,
      addToast,
    ]
  );

  const handleSelectPoolGroup = useCallback(
    (groupId: string | null) => {
      updateWidget(widget.id, {
        config: { ...config, rosterPoolGroupId: groupId },
      });
    },
    [widget.id, config, updateWidget]
  );

  const handleResetAll = useCallback(() => {
    persistAssignments({
      ...assignments,
      ...resetAllAssignments(activeRoster.map((s) => s.id)),
    });
  }, [persistAssignments, activeRoster, assignments]);

  const handleResetStation = useCallback(
    (stationId: string) => {
      persistAssignments(resetStation(assignments, stationId));
    },
    [persistAssignments, assignments]
  );

  const handleRotate = useCallback(() => {
    if (orderedStations.length < 2) {
      addToast('Add at least two stations to rotate.', 'info');
      return;
    }
    const result = rotateAssignments(orderedStations, assignments);
    persistAssignments(result.assignments);
    if (result.stuckStudents.length > 0) {
      addToast(
        `${result.stuckStudents.length} student${result.stuckStudents.length === 1 ? '' : 's'} could not rotate (stations full).`,
        'info'
      );
    }
  }, [orderedStations, assignments, persistAssignments, addToast]);

  const shuffleConstraints = useMemo((): ShuffleConstraints => {
    if (!currentRoster) return {};
    const present = new Set(activeRoster.map((s) => s.id));

    const keepApart = new Map<string, Set<string>>();
    for (const student of currentRoster.students) {
      if (!present.has(student.id)) continue;
      const avoid = (student.restrictedStudentIds ?? []).filter((id) =>
        present.has(id)
      );
      if (avoid.length > 0) keepApart.set(student.id, new Set(avoid));
    }

    const keepTogether = rosterGroupsEnabled
      ? (config.lockedRosterGroupIds ?? [])
          .map(
            (groupId) =>
              currentRoster.groups?.find((g) => g.id === groupId)?.studentIds ??
              []
          )
          .map((ids) => ids.filter((id) => present.has(id)))
          .filter((ids) => ids.length > 1)
      : [];

    return { keepApart, keepTogether };
  }, [
    currentRoster,
    activeRoster,
    config.lockedRosterGroupIds,
    rosterGroupsEnabled,
  ]);

  const handleShuffle = useCallback(() => {
    if (orderedStations.length === 0) {
      addToast('Add at least one station first.', 'info');
      return;
    }
    if (activeRoster.length === 0) {
      addToast('No students in the active class.', 'info');
      return;
    }
    const result = shuffleStudentsIntoStations(
      orderedStations,
      activeRoster.map((s) => s.id),
      Math.random,
      shuffleConstraints
    );
    persistAssignments({ ...assignments, ...result.assignments });
    if (result.overflowStudents.length > 0) {
      addToast(
        `${result.overflowStudents.length} student${result.overflowStudents.length === 1 ? '' : 's'} unassigned (over capacity).`,
        'info'
      );
    }
    if (result.splitCohorts > 0) {
      addToast(
        `${result.splitCohorts} group${result.splitCohorts === 1 ? ' was' : 's were'} too big for any station and had to be split.`,
        'info'
      );
    }
    if (result.apartConflicts.length > 0) {
      addToast(
        `Couldn't keep ${result.apartConflicts.length} student${result.apartConflicts.length === 1 ? '' : 's'} apart — not enough stations.`,
        'info'
      );
    }
  }, [
    orderedStations,
    activeRoster,
    assignments,
    persistAssignments,
    addToast,
    shuffleConstraints,
  ]);

  const lastTriggerRef = useRef(config.rotationTrigger ?? 0);
  const claimTrigger = useBoardTriggerClaim(widget.id);
  const handleRotateRef = useRef(handleRotate);
  // eslint-disable-next-line react-hooks/refs
  handleRotateRef.current = handleRotate;
  useEffect(() => {
    const trigger = config.rotationTrigger ?? 0;
    if (trigger > lastTriggerRef.current) {
      lastTriggerRef.current = trigger;
      void claimTrigger(trigger).then((won) => {
        if (won) handleRotateRef.current();
      });
    }
  }, [config.rotationTrigger, claimTrigger]);

  const dropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
      styles: { active: { opacity: '0.5' } },
    }),
  };

  if (orderedStations.length === 0) {
    return (
      <>
        <ScaledEmptyState
          icon={LayoutGrid}
          title="No stations yet"
          subtitle={
            face.addButton ? undefined : 'Flip to add your first station.'
          }
          action={face.addButton}
        />
        {face.layer}
      </>
    );
  }

  const cardColor = config.cardColor ?? '#f8fafc';
  const cardOpacity = config.cardOpacity ?? 0.4;

  const fontClassName = getFontClass(
    config.fontFamily ?? 'global',
    activeDashboard?.globalStyle?.fontFamily ?? 'sans'
  );
  const fontColor = config.fontColor;

  const cols = Math.min(
    3,
    Math.max(1, Math.ceil(Math.sqrt(orderedStations.length)))
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragCancel={handleDragCancel}
      onDragEnd={handleDragEnd}
    >
      <WidgetLayout
        padding="p-0"
        header={
          <div
            className={`flex justify-between items-center border-b border-slate-100 ${fontClassName}`}
            style={{
              backgroundColor: hexToRgba(cardColor, cardOpacity),
              padding: 'min(8px, 2cqmin) min(12px, 2.5cqmin)',
              paddingRight: showsConnectionTab ? 52 : undefined,
              gap: 'min(10px, 2cqmin)',
            }}
          >
            {/* Title takes leftover space and yields first; narrow cards drop the Shuffle and Rotate labels. */}
            <div
              className="flex items-center min-w-0 flex-1"
              style={{ gap: 'min(8px, 2cqmin)' }}
            >
              <SectionLabel
                as="h3"
                size="inherit"
                weight="black"
                tone="inherit"
                space="none"
                className="truncate"
                style={{
                  fontSize:
                    'calc(min(13px, 4.2cqmin) * var(--widget-text-scale, 1))',
                  color: fontColor ?? '#334155',
                }}
              >
                Stations
              </SectionLabel>
            </div>

            <div
              className="flex items-center min-w-0 ml-auto overflow-x-auto no-scrollbar"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              {config.rosterMode !== 'custom' && rosters.length > 0 && (
                <>
                  <AbsentButton
                    roster={currentRoster}
                    anchor={tourAttr('stations.absent', widget.id, widget.type)}
                  />
                  <ActiveClassChip
                    compact
                    className="min-w-0"
                    rosterId={widgetRoster.rosterId}
                    onSelectRoster={(id: string) =>
                      widgetRoster.selectRoster(id)
                    }
                    selectAnchor={tourAttr(
                      'stations.select-class',
                      widget.id,
                      widget.type
                    )}
                    {...(rosterGroupsEnabled
                      ? {
                          groupSelection: {
                            selectedGroupId: config.rosterPoolGroupId ?? null,
                            onSelectGroup: handleSelectPoolGroup,
                          },
                        }
                      : {})}
                  />
                </>
              )}
              <Button
                {...tourAttr('stations.shuffle', widget.id, widget.type)}
                onClick={handleShuffle}
                variant="ghost"
                size="sm"
                className="shrink-0 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-brand-blue-primary"
                style={{
                  padding:
                    'clamp(6px, 1.5cqmin, 10px) clamp(10px, 2.5cqmin, 18px)',
                  height: 'clamp(32px, 8cqmin, 48px)',
                  fontSize:
                    'calc(clamp(11px, 3.5cqmin, 18px) * var(--widget-text-scale, 1))',
                }}
                title="Shuffle students into stations"
                aria-label="Shuffle"
              >
                <Shuffle
                  style={{
                    width: 'clamp(14px, 4cqmin, 22px)',
                    height: 'clamp(14px, 4cqmin, 22px)',
                  }}
                />
                <SectionLabel
                  as="span"
                  size="inherit"
                  weight="black"
                  tone="inherit"
                  block={false}
                  className="hidden [@container(min-width:480px)]:inline"
                  style={{
                    fontSize:
                      'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
                    marginLeft: 'min(4px, 1cqmin)',
                  }}
                >
                  Shuffle
                </SectionLabel>
              </Button>
              <Button
                {...tourAttr('stations.rotate', widget.id, widget.type)}
                onClick={() => {
                  reportHandAction(widget.id, 'next');
                  handleRotate();
                }}
                variant="ghost"
                size="sm"
                className="shrink-0 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-brand-blue-primary"
                style={{
                  padding:
                    'clamp(6px, 1.5cqmin, 10px) clamp(10px, 2.5cqmin, 18px)',
                  height: 'clamp(32px, 8cqmin, 48px)',
                  fontSize:
                    'calc(clamp(11px, 3.5cqmin, 18px) * var(--widget-text-scale, 1))',
                }}
                title="Rotate clockwise"
                aria-label="Rotate"
              >
                <RefreshCw
                  style={{
                    width: 'clamp(14px, 4cqmin, 22px)',
                    height: 'clamp(14px, 4cqmin, 22px)',
                  }}
                />
                <SectionLabel
                  as="span"
                  size="inherit"
                  weight="black"
                  tone="inherit"
                  block={false}
                  className="hidden [@container(min-width:480px)]:inline"
                  style={{
                    fontSize:
                      'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
                    marginLeft: 'min(4px, 1cqmin)',
                  }}
                >
                  Rotate
                </SectionLabel>
              </Button>
              <Button
                {...tourAttr('stations.reset-all', widget.id, widget.type)}
                onClick={handleResetAll}
                variant="ghost"
                size="sm"
                className="shrink-0 rounded-xl bg-white border border-slate-200 text-slate-400 hover:text-brand-red-primary"
                style={{
                  padding: 'clamp(6px, 1.5cqmin, 10px)',
                  width: 'clamp(32px, 8cqmin, 48px)',
                  height: 'clamp(32px, 8cqmin, 48px)',
                }}
                title="Reset all"
                aria-label="Reset all"
              >
                <RotateCcw
                  style={{
                    width: 'clamp(14px, 4cqmin, 22px)',
                    height: 'clamp(14px, 4cqmin, 22px)',
                  }}
                />
              </Button>
            </div>
          </div>
        }
        content={
          <div
            className={`flex flex-col h-full w-full overflow-hidden ${fontClassName}`}
            style={{
              padding: 'min(10px, 2cqmin)',
              gap: 'min(10px, 2cqmin)',
            }}
          >
            <div
              className="grid flex-1"
              style={{
                gap: 'min(10px, 2cqmin)',
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                gridAutoRows: 'minmax(0, 1fr)',
                minHeight: 0,
              }}
            >
              {orderedStations.map((station) => {
                const members = grouped.byStation[station.id] ?? [];
                const isFull =
                  station.maxStudents != null &&
                  members.length >= station.maxStudents;
                return (
                  <StationCard
                    key={station.id}
                    station={station}
                    pencil={face.pencil(station)}
                    members={members}
                    onUnassign={(studentId) => {
                      const next = { ...assignments, [studentId]: null };
                      persistAssignments(next);
                    }}
                    onResetStation={() => handleResetStation(station.id)}
                    isFull={isFull}
                    fontClassName={fontClassName}
                    bodyTextColor={fontColor}
                    cardColor={cardColor}
                    cardOpacity={cardOpacity}
                    widgetId={widget.id}
                    widgetType={widget.type}
                    stationNumber={
                      stations.findIndex((s) => s.id === station.id) + 1
                    }
                  />
                );
              })}
            </div>

            <div className="flex flex-col" style={{ maxHeight: '40cqh' }}>
              <DroppableZone
                id={UNASSIGNED_DROP_ID}
                className={`${grouped.unassigned.length > 0 ? 'flex-1' : 'flex-none'} border-2 border-dashed border-slate-200 rounded-3xl overflow-y-auto custom-scrollbar shadow-inner`}
                style={{
                  backgroundColor: hexToRgba(cardColor, cardOpacity),
                  padding: 'min(10px, 2cqmin)',
                  minHeight: 'min(56px, 10cqmin)',
                }}
                activeClassName="bg-slate-100 border-brand-blue-primary ring-4 ring-brand-blue-lighter/20"
              >
                <div
                  className={`flex flex-col items-center ${grouped.unassigned.length > 0 ? 'min-h-full' : ''}`}
                >
                  <div
                    className="flex items-center"
                    style={{
                      gap: 'min(6px, 1.5cqmin)',
                      marginBottom:
                        grouped.unassigned.length > 0
                          ? 'min(8px, 2cqmin)'
                          : '0',
                    }}
                  >
                    <Users
                      style={{
                        width: 'min(14px, 4cqmin)',
                        height: 'min(14px, 4cqmin)',
                      }}
                      className="text-slate-300"
                    />
                    <SectionLabel
                      as="span"
                      size="inherit"
                      weight="black"
                      tone="inherit"
                      block={false}
                      style={{
                        fontSize:
                          'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                        color: fontColor ?? '#64748b',
                      }}
                    >
                      Unassigned ({grouped.unassigned.length})
                    </SectionLabel>
                  </div>

                  <div
                    className="flex flex-wrap justify-center w-full"
                    style={{ gap: 'min(6px, 1.5cqmin)' }}
                  >
                    {grouped.unassigned.map((student) => (
                      <DraggableStudent
                        key={student.id}
                        id={student.id}
                        name={student.name}
                        className={studentChipClass}
                        style={{
                          ...studentChipStyle,
                          ...(fontColor ? { color: fontColor } : {}),
                        }}
                      />
                    ))}
                  </div>
                </div>
              </DroppableZone>
            </div>
          </div>
        }
      />

      {face.layer}

      <DragOverlay
        dropAnimation={dropAnimation}
        modifiers={[snapCenterToCursor]}
      >
        {activeId ? (
          <div
            data-no-drag="true"
            className="bg-brand-blue-primary border-b-4 border-brand-blue-dark rounded-2xl font-black text-white shadow-2xl scale-110 opacity-95 cursor-grabbing pointer-events-none"
            style={{
              padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
              fontSize: 'calc(min(14px, 6cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {activeRoster.find((s) => s.id === activeId)?.name ?? activeId}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
};
