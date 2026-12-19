import { useCallback, useEffect } from 'react';
import type { ClassRoster, Dashboard, WidgetData, WidgetType } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import type { TourAnchorId } from '@/config/tourAnchors';
import { getRunClassIds } from '@/components/widgets/Projects/runClassRegistry';
import { projectClassIdFor } from '@/components/widgets/Projects/projectSteps';
import { resolveBoardClassId } from '@/components/widgets/Projects/boardHelpers';

const switchOthersTourId = 'class.switch-others' satisfies TourAnchorId;

export const LIVE_ROSTER_TYPES: readonly WidgetType[] = [
  'random',
  'seating-chart',
  'checklist',
  'stations',
  'lunchCount',
];

type RosterIds = Pick<ClassRoster, 'id'>[];

const has = (rosters: RosterIds, id: string | null | undefined): id is string =>
  !!id && rosters.some((r) => r.id === id);

export function usesClass(widget: Pick<WidgetData, 'type' | 'config'>) {
  if (!LIVE_ROSTER_TYPES.includes(widget.type)) return false;
  const config = widget.config as { rosterMode?: string; mode?: string };
  if (widget.type === 'checklist' && config.mode !== 'roster') return false;
  return config.rosterMode !== 'custom';
}

export function startingRosterId(
  rosters: RosterIds,
  defaultRosterId: string | null | undefined
): string | null {
  if (has(rosters, defaultRosterId)) return defaultRosterId;
  return rosters.length === 1 ? rosters[0].id : null;
}

export function resolveWidgetRosterId(args: {
  own: string | null | undefined;
  rosters: RosterIds;
  defaultRosterId: string | null | undefined;
  viewerId: string | null;
  readOnly: boolean;
}): string | null {
  const { own, rosters, defaultRosterId, viewerId, readOnly } = args;
  if (own) {
    if (rosters.length === 0 || has(rosters, own)) return own;
    if (!readOnly) return null;
  }
  if (readOnly && has(rosters, viewerId)) return viewerId;
  return startingRosterId(rosters, defaultRosterId);
}

export const CLASS_SCOPED_CLEARS: Partial<
  Record<WidgetType, Record<string, unknown>>
> = {
  random: {
    lastResult: null,
    remainingStudents: [],
    jigsawHomeGroups: null,
    jigsawExpertGroups: null,
    jigsawView: 'home',
    lockedNames: [],
    unassignedNames: [],
    doneNames: [],
    lockedRosterGroupIds: [],
    rosterPoolGroupId: null,
  },
  'seating-chart': { rosterPoolGroupId: null },
  checklist: { rosterPoolGroupId: null },
  lunchCount: { rosterPoolGroupId: null },
  stations: { rosterPoolGroupId: null, lockedRosterGroupIds: [] },
};

export function classSwitchPatch(
  type: WidgetType,
  rosterId: string
): Record<string, unknown> {
  return { ...(CLASS_SCOPED_CLEARS[type] ?? {}), rosterId };
}

export function projectsOnOtherClass(
  dashboard: Pick<Dashboard, 'widgets'> | null | undefined,
  classId: string | null
): WidgetData[] {
  if (!classId) return [];
  return (dashboard?.widgets ?? []).filter((w) => {
    if (w.type !== 'projects') return false;
    const runIds = getRunClassIds(w.id);
    if (!runIds.includes(classId)) return false;
    const saved = (w.config as { boardClassId?: string }).boardClassId;
    return resolveBoardClassId(saved, [...runIds]) !== classId;
  });
}

export function widgetsOnOtherClass(
  dashboard: Pick<Dashboard, 'widgets'> | null | undefined,
  selfId: string,
  rosterId: string
): WidgetData[] {
  return (dashboard?.widgets ?? []).filter(
    (w) =>
      w.id !== selfId &&
      usesClass(w) &&
      (w.config as { rosterId?: string }).rosterId !== rosterId
  );
}

export function useStartingRosterId(): string | null {
  const { rosters, activeDashboard } = useDashboard();
  return startingRosterId(rosters, activeDashboard?.defaultRosterId);
}

interface UseWidgetRosterOptions {
  stamp?: boolean;
  preferredRosterId?: string | null;
}

export function useWidgetRoster(
  widget: Pick<WidgetData, 'id' | 'type' | 'config'>,
  { stamp = false, preferredRosterId = null }: UseWidgetRosterOptions = {}
) {
  const {
    rosters,
    viewerRosterId,
    setViewerRoster,
    activeDashboard,
    updateWidget,
    updateDashboard,
    addToast,
    isActiveBoardReadOnly,
  } = useDashboard();
  const readOnly = isActiveBoardReadOnly === true;
  const config = widget.config as { rosterId?: string };
  const own = config.rosterId;
  const defaultRosterId = activeDashboard?.defaultRosterId;
  const active = usesClass(widget);

  const rosterId = resolveWidgetRosterId({
    own,
    rosters,
    defaultRosterId,
    viewerId: viewerRosterId,
    readOnly,
  });
  const roster = rosters.find((r) => r.id === rosterId) ?? null;

  const stampId =
    stamp && active && !readOnly && !own && rosters.length > 0
      ? has(rosters, preferredRosterId)
        ? preferredRosterId
        : startingRosterId(rosters, defaultRosterId)
      : null;
  const seedDefault =
    stampId !== null && !has(rosters, defaultRosterId) ? stampId : null;
  useEffect(() => {
    if (!stampId) return;
    updateWidget(
      widget.id,
      { config: { rosterId: stampId } },
      { skipHistory: true }
    );
    if (seedDefault) updateDashboard({ defaultRosterId: seedDefault });
  }, [stampId, seedDefault, widget.id, updateWidget, updateDashboard]);

  const selectRoster = useCallback(
    (nextId: string, extra: Record<string, unknown> = {}) => {
      if (readOnly) {
        if (nextId !== viewerRosterId) setViewerRoster(nextId);
        return;
      }
      const changed = nextId !== rosterId;
      updateWidget(widget.id, {
        config: changed
          ? { ...classSwitchPatch(widget.type, nextId), ...extra }
          : { rosterId: nextId, ...extra },
      });
      if (!changed) return;
      updateDashboard({ defaultRosterId: nextId });
      const others = widgetsOnOtherClass(activeDashboard, widget.id, nextId);
      const nextRoster = rosters.find((r) => r.id === nextId);
      const classId = nextRoster ? projectClassIdFor(nextRoster) : null;
      const projects = projectsOnOtherClass(activeDashboard, classId);
      const count = others.length + projects.length;
      if (count === 0) return;
      addToast(`${nextRoster?.name ?? ''} selected.`, 'info', {
        label:
          count === 1
            ? 'Switch the other widget too'
            : `Switch the other ${count} widgets too`,
        tourId: switchOthersTourId,
        onClick: () => {
          for (const other of others) {
            updateWidget(other.id, {
              config: classSwitchPatch(other.type, nextId),
            });
          }
          for (const project of projects) {
            updateWidget(project.id, { config: { boardClassId: classId } });
          }
          updateDashboard({ defaultRosterId: nextId });
        },
      });
    },
    [
      readOnly,
      rosterId,
      viewerRosterId,
      setViewerRoster,
      updateWidget,
      updateDashboard,
      addToast,
      activeDashboard,
      rosters,
      widget.id,
      widget.type,
    ]
  );

  return { rosterId, roster, selectRoster };
}
