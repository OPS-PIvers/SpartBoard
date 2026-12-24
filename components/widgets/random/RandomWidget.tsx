import React, {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  useLayoutEffect,
} from 'react';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { prefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import { useDashboardCanvasStateGetter } from '@/context/dashboardCanvasStore';
import { useBoardTriggerClaim } from '@/hooks/useBoardTriggerClaim';
import {
  WidgetData,
  RandomConfig,
  TimeToolConfig,
  RandomGroup,
  SharedGroup,
  ScoreboardTeam,
  ScoreboardConfig,
  Student,
} from '@/types';
import { Button } from '@/components/common/Button';
import { getRandomInt, shuffleArray } from '@/utils/randomHelpers';
import { AbsentStudentsModal } from '@/components/common/AbsentStudentsModal';
import { RandomClassContextButton } from './RandomClassContextButton';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import {
  Users,
  RefreshCw,
  Shuffle,
  Layers,
  RotateCcw,
  Trophy,
  UserX,
  UserPlus,
  Puzzle,
  Home,
  Sparkles,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  DndContext,
  DragEndEvent,
  DragStartEvent,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  pointerWithin,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { getAudioCtx, playTick, playWinner } from './audioUtils';
import { getLocalIsoDate } from '@/utils/localDate';
import { logError } from '@/utils/logError';
import { combineRosterNames } from '@/utils/rosterNameLists';
import { beginWidgetDrag, endWidgetDrag } from '@/utils/widgetDragFlag';
import {
  makeGroupsWithLockedCohorts,
  makeJigsawExpertGroups,
  makeNameGroups,
  makeNameGroupsByCount,
  makeRestrictedGroups,
  makeRestrictedGroupsByCount,
  safeSize,
  makeAvoidingRecent,
  addRecentGrouping,
  replaceLastRecentGrouping,
  type RecentGrouping,
} from './groupMaker';
import {
  toggleLockedName,
  moveNameToGroup,
  rotateGroups,
  mergeLockedWithFresh,
  shuffleWithLocks,
} from './randomEditHelpers';
import { withViewTransition } from '@/utils/viewTransition';

import { RandomWheel } from './RandomWheel';
import { RandomSlots } from './RandomSlots';
import { RandomFlash, RANDOM_FLASH_PLACEHOLDER } from './RandomFlash';

const PLACEHOLDER_LENGTH = RANDOM_FLASH_PLACEHOLDER.length;
import {
  useFaceEditEnabled,
  useWidgetFaceEdit,
} from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { RandomGroups } from './RandomGroups';
import { buildNameFormatter, type NameParts } from './displayNames';
import {
  defaultGroupLook,
  defaultRandomGroupName,
  isPlainGroupName,
} from './groupNames';
import { GroupSizeStepper } from './GroupSizeStepper';
import { ShuffleList } from './ShuffleList';
import { resolveBaseTextScale } from '@/config/widgetAppearance';
import { timeToolClockReducer } from '@/utils/timeToolClock';
import { reportHandAction } from '@/utils/connectionSignals';
import { currentShuffleName } from '@/utils/randomCurrentName';
import {
  followLeaderId,
  followerIds,
  liveConnections,
} from '@/utils/connectionEngine';
import { teamsFromGroups } from '@/components/widgets/Scoreboard/groupTeams';
import { usesLegacyToggles } from '@/utils/legacyConnections';
import { useNamesFromStations } from './useNamesFromStations';
import { inferRandomRosterId } from './widgetRoster';

import { WidgetLayout } from '../WidgetLayout';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SelectClassButton } from '@/components/common/SelectClassButton';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { clearConnectionTab } from '@/components/connections/connectionTabInset';
import { SectionLabel } from '@/components/common/SectionLabel';

interface ModeCycleEntry {
  id: string;
  labelKey: string;
  defaultLabel: string;
  icon: LucideIcon;
}

const MODE_CYCLE: readonly ModeCycleEntry[] = [
  {
    id: 'single',
    labelKey: 'widgets.random.modes.single',
    defaultLabel: 'Pick One',
    icon: UserPlus,
  },
  {
    id: 'shuffle',
    labelKey: 'widgets.random.modes.shuffle',
    defaultLabel: 'Shuffle',
    icon: Layers,
  },
  {
    id: 'groups',
    labelKey: 'widgets.random.modes.groups',
    defaultLabel: 'Groups',
    icon: Users,
  },
  {
    id: 'jigsaw',
    labelKey: 'widgets.random.modes.jigsaw',
    defaultLabel: 'Jigsaw',
    icon: Puzzle,
  },
];

const CLEARED_DRAW: Partial<RandomConfig> = {
  lastResult: null,
  remainingStudents: [],
  jigsawHomeGroups: null,
  jigsawExpertGroups: null,
  jigsawView: 'home',
  lockedNames: [],
  unassignedNames: [],
};

export const RandomWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { t } = useTranslation();
  const {
    updateWidget,
    updateDashboard,
    addWidget,
    addToast,
    rosters,
    activeDashboard,
    isActiveBoardReadOnly,
    setViewerRoster,
  } = useDashboard();
  const getCanvasState = useDashboardCanvasStateGetter();
  const faceEditOn = useFaceEditEnabled();
  const { editing: faceEditing } = useWidgetFaceEdit(widget);
  const groupControls = !faceEditOn
    ? 'always'
    : faceEditing
      ? 'selected'
      : 'hidden';
  const rosterGroupsEnabled = useRosterGroupsGate();
  const config = widget.config as RandomConfig;
  const {
    firstNames = '',
    lastNames = '',
    mode = 'single',
    soundEnabled = true,
    rosterMode = 'class',
    autoStartTimer = false,
    visualStyle = 'flash',
    groupSize: configGroupSize,
    groupingMode = 'size',
    numGroups: configNumGroups,
    jigsawHomeGroups,
    jigsawExpertGroups,
    jigsawView = 'home',
    numExpertGroups: configNumExpertGroups,
    numHomeGroups: configNumHomeGroups,
    rosterPoolGroupId = null,
  } = config;
  const lockedRosterGroupIds = useMemo(
    () =>
      Array.isArray(config.lockedRosterGroupIds)
        ? config.lockedRosterGroupIds
        : [],
    [config.lockedRosterGroupIds]
  );
  const lockedNames = useMemo(
    () => (Array.isArray(config.lockedNames) ? config.lockedNames : []),
    [config.lockedNames]
  );
  const doneNames = useMemo(
    () => (Array.isArray(config.doneNames) ? config.doneNames : []),
    [config.doneNames]
  );
  const connectionsOn = useConnectionsEnabled();
  useNamesFromStations(widget, connectionsOn);
  const avoidRecentPartners = config.avoidRecentPartners === true;
  const useLegacy = usesLegacyToggles(connectionsOn, widget.config);
  const useLegacyRef = useRef(useLegacy);
  useLayoutEffect(() => {
    useLegacyRef.current = useLegacy;
  }, [useLegacy]);
  const inSequence =
    connectionsOn &&
    liveConnections(
      activeDashboard?.connections,
      activeDashboard?.widgets ?? []
    ).some(
      (c) =>
        c.kind === 'sequence' &&
        c.steps.some((s) => s.actions.some((a) => a.widgetId === widget.id))
    );
  const currentName = inSequence ? currentShuffleName(config) : null;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 120, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const groupSize = configGroupSize ?? (mode === 'jigsaw' ? 4 : 3);
  const groupCountMode = mode === 'groups' && groupingMode === 'count';

  const remainingStudents = Array.isArray(config.remainingStudents)
    ? config.remainingStudents
    : [];

  const normalizeLastResult = (
    raw: RandomConfig['lastResult']
  ): string | string[] | string[][] | RandomGroup[] => {
    if (
      Array.isArray(raw) &&
      raw.length > 0 &&
      typeof raw[0] === 'object' &&
      raw[0] !== null &&
      'names' in raw[0]
    ) {
      return raw;
    }
    return (raw as string | string[] | string[][]) ?? '';
  };

  const [isSpinning, setIsSpinning] = useState(false);
  const spinningRef = useRef(false);
  const [displayResult, setDisplayResult] = useState<
    string | string[] | string[][] | RandomGroup[]
  >(() => normalizeLastResult(config.lastResult));
  const [rotation, setRotation] = useState(0);

  const spinGenRef = useRef(0);

  const soundEnabledRef = useRef(soundEnabled);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  soundEnabledRef.current = soundEnabled;

  const activeDashboardRef = useRef(activeDashboard);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  activeDashboardRef.current = activeDashboard;

  const [prevLastResult, setPrevLastResult] = useState(config.lastResult);
  if (config.lastResult !== prevLastResult) {
    setPrevLastResult(config.lastResult);
    setDisplayResult(normalizeLastResult(config.lastResult));
  }

  const [localJigsaw, setLocalJigsaw] = useState<{
    home: RandomGroup[];
    expert: RandomGroup[];
  } | null>(() => {
    const h = config.jigsawHomeGroups;
    const e = config.jigsawExpertGroups;
    if (Array.isArray(h) && h.length > 0) {
      return { home: h, expert: Array.isArray(e) ? e : [] };
    }
    return null;
  });

  const [prevJigsawHome, setPrevJigsawHome] = useState(jigsawHomeGroups);
  if (jigsawHomeGroups !== prevJigsawHome) {
    setPrevJigsawHome(jigsawHomeGroups);
    if (Array.isArray(jigsawHomeGroups) && jigsawHomeGroups.length > 0) {
      setLocalJigsaw({
        home: jigsawHomeGroups,
        expert: Array.isArray(jigsawExpertGroups) ? jigsawExpertGroups : [],
      });
    } else {
      setLocalJigsaw(null);
    }
  }

  const widgetRoster = useWidgetRoster(widget, {
    stamp: true,
    preferredRosterId: inferRandomRosterId(config, rosters),
  });
  const widgetRosterId = widgetRoster.rosterId;
  const rosterPinned = typeof config.rosterId === 'string';
  const savedRosterId = config.rosterId ?? widgetRosterId;

  const lastRosterRef = useRef<{
    id: string | null;
    mode: string;
    pool: string | null;
    pinned: boolean;
  }>({
    id: savedRosterId,
    mode: rosterMode,
    pool: rosterPoolGroupId,
    pinned: rosterPinned,
  });

  useEffect(() => {
    const justPinned = rosterPinned && !lastRosterRef.current.pinned;
    const changed =
      (savedRosterId !== lastRosterRef.current.id && !justPinned) ||
      rosterMode !== lastRosterRef.current.mode ||
      rosterPoolGroupId !== lastRosterRef.current.pool;
    lastRosterRef.current = {
      id: savedRosterId,
      mode: rosterMode,
      pool: rosterPoolGroupId,
      pinned: rosterPinned,
    };

    if (changed) {
      const hasTransientState =
        config.lastResult != null ||
        (config.remainingStudents?.length ?? 0) > 0 ||
        (config.jigsawHomeGroups?.length ?? 0) > 0 ||
        (config.jigsawExpertGroups?.length ?? 0) > 0 ||
        (config.lockedNames?.length ?? 0) > 0 ||
        (config.unassignedNames?.length ?? 0) > 0;
      if (hasTransientState) {
        spinGenRef.current += 1;
        updateWidget(widget.id, { config: { ...CLEARED_DRAW } });
        // eslint-disable-next-line react-hooks/set-state-in-effect -- clears local jigsaw state when the roster changes
        setLocalJigsaw(null);
      }
    }
  }, [
    savedRosterId,
    rosterPinned,
    widget.id,
    updateWidget,
    config,
    rosterMode,
    rosterPoolGroupId,
  ]);

  const lastExternalTriggerRef = useRef(config.externalTrigger ?? 0);
  const claimTrigger = useBoardTriggerClaim(widget.id);

  const activeRoster = useMemo(
    () => rosters.find((r) => r.id === widgetRosterId),
    [rosters, widgetRosterId]
  );

  const presentClassStudents = useMemo<Student[]>(() => {
    if (rosterMode !== 'class' || !activeRoster) return [];
    const today = getLocalIsoDate();
    const absentIds =
      activeRoster.absent?.date === today
        ? new Set(activeRoster.absent.studentIds)
        : new Set<string>();
    const pool =
      rosterGroupsEnabled && rosterPoolGroupId
        ? activeRoster.groups?.find((g) => g.id === rosterPoolGroupId)
        : undefined;
    const inPool = pool ? new Set(pool.studentIds) : null;
    return activeRoster.students.filter(
      (s) => !absentIds.has(s.id) && (!inPool || inPool.has(s.id))
    );
  }, [activeRoster, rosterMode, rosterPoolGroupId, rosterGroupsEnabled]);

  const lockedCohorts = useMemo<string[][]>(() => {
    if (!rosterGroupsEnabled || rosterMode !== 'class' || !activeRoster) {
      return [];
    }
    const inPool = new Set(presentClassStudents.map((s) => s.id));
    return lockedRosterGroupIds
      .map((id) =>
        (
          activeRoster.groups?.find((g) => g.id === id)?.studentIds ?? []
        ).filter((sid) => inPool.has(sid))
      )
      .filter((ids) => ids.length > 0);
  }, [
    rosterGroupsEnabled,
    rosterMode,
    activeRoster,
    lockedRosterGroupIds,
    presentClassStudents,
  ]);

  const students = useMemo(() => {
    if (rosterMode === 'class' && activeRoster) {
      return presentClassStudents.map((s) =>
        `${s.firstName} ${s.lastName}`.trim()
      );
    }

    return combineRosterNames(firstNames, lastNames);
  }, [firstNames, lastNames, activeRoster, rosterMode, presentClassStudents]);

  const nameFormat = config.nameFormat ?? 'first-last';
  const formatName = useMemo(() => {
    let people: NameParts[];
    if (rosterMode === 'class' && activeRoster) {
      people = activeRoster.students.map((s) => ({
        first: s.firstName,
        last: s.lastName,
      }));
    } else {
      const firsts = firstNames.split('\n');
      const lasts = lastNames.split('\n');
      people = Array.from(
        { length: Math.max(firsts.length, lasts.length) },
        (_, i) => ({ first: firsts[i] ?? '', last: lasts[i] ?? '' })
      );
    }
    return buildNameFormatter(people, nameFormat);
  }, [rosterMode, activeRoster, firstNames, lastNames, nameFormat]);
  const shownStudents = useMemo(
    () => students.map(formatName),
    [students, formatName]
  );
  const shownResult =
    typeof displayResult === 'string'
      ? formatName(displayResult)
      : displayResult;

  const studentsRef = useRef(students);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  studentsRef.current = students;

  const estimatedHomeGroupCount = Math.max(
    1,
    Math.ceil(students.length / safeSize(groupSize))
  );
  const displayNumHomeGroups = Math.max(
    2,
    configNumHomeGroups ?? estimatedHomeGroupCount
  );
  const displayNumExpertGroups =
    configNumExpertGroups ?? Math.max(2, Math.ceil(displayNumHomeGroups / 2));

  const displayNumGroups = Math.max(
    2,
    configNumGroups ?? estimatedHomeGroupCount
  );

  const setGroupSize = (next: number) => {
    updateWidget(widget.id, {
      config: { groupSize: next },
    });
  };
  const setNumExpertGroups = (next: number) => {
    updateWidget(widget.id, {
      config: { numExpertGroups: next },
    });
  };
  const setNumHomeGroups = (next: number) => {
    updateWidget(widget.id, {
      config: { numHomeGroups: next },
    });
  };
  const setNumGroups = (next: number) => {
    updateWidget(widget.id, {
      config: { numGroups: next },
    });
  };
  const toggleGroupingMode = () => {
    updateWidget(widget.id, {
      config: groupCountMode
        ? {
            groupingMode: 'size',
            groupSize: Math.max(
              2,
              Math.ceil(students.length / Math.max(1, displayNumGroups))
            ),
          }
        : {
            groupingMode: 'count',
            numGroups: Math.max(2, estimatedHomeGroupCount),
          },
    });
  };

  const desiredPlaceholderCount = useMemo(() => {
    if (mode === 'jigsaw') return Math.max(1, displayNumHomeGroups);
    if (mode === 'groups')
      return Math.max(
        1,
        groupCountMode ? displayNumGroups : estimatedHomeGroupCount
      );
    return 0;
  }, [
    mode,
    displayNumHomeGroups,
    estimatedHomeGroupCount,
    groupCountMode,
    displayNumGroups,
  ]);

  const buildPlaceholders = (count: number): RandomGroup[] =>
    Array.from({ length: count }, () => ({
      id: crypto.randomUUID(),
      names: [],
    }));

  const [placeholderGroups, setPlaceholderGroups] = useState<RandomGroup[]>(
    () => buildPlaceholders(desiredPlaceholderCount)
  );
  const [prevDesiredPlaceholderCount, setPrevDesiredPlaceholderCount] =
    useState(desiredPlaceholderCount);
  if (prevDesiredPlaceholderCount !== desiredPlaceholderCount) {
    setPrevDesiredPlaceholderCount(desiredPlaceholderCount);
    setPlaceholderGroups(buildPlaceholders(desiredPlaceholderCount));
  }

  const absentCount = useMemo(() => {
    if (rosterMode !== 'class' || !activeRoster) return 0;
    const today = getLocalIsoDate();
    if (activeRoster.absent?.date !== today) return 0;
    return activeRoster.absent.studentIds.length;
  }, [activeRoster, rosterMode]);

  const [absentModalOpen, setAbsentModalOpen] = useState(false);

  const handleSelectPoolGroup = useCallback(
    (groupId: string | null) => {
      updateWidget(widget.id, {
        config: { rosterPoolGroupId: groupId },
      });
    },
    [updateWidget, widget.id]
  );

  const handleSelectClass = (rosterId: string, groupId: string | null) => {
    if (isActiveBoardReadOnly) {
      if (rosterId !== widgetRosterId) setViewerRoster(rosterId);
      return;
    }
    if (rosterId !== widgetRosterId) {
      spinGenRef.current += 1;
      setLocalJigsaw(null);
    }
    widgetRoster.selectRoster(rosterId, { rosterPoolGroupId: groupId });
  };

  const handleReset = () => {
    spinGenRef.current += 1;
    const update: Partial<RandomConfig> = {
      remainingStudents: [],
      lastResult: null,
      jigsawHomeGroups: null,
      jigsawExpertGroups: null,
      jigsawView: 'home',
      lockedNames: [],
      unassignedNames: [],
    };
    updateWidget(widget.id, { config: update });
    setLocalJigsaw(null);
    setDisplayResult('');
    setRotation(0);
  };

  const currentModeMeta =
    MODE_CYCLE.find((m) => m.id === mode) ?? MODE_CYCLE[0];
  const currentModeLabel = t(currentModeMeta.labelKey, {
    defaultValue: currentModeMeta.defaultLabel,
  });
  const ModeIcon = currentModeMeta.icon;

  const cycleMode = () => {
    const idx = MODE_CYCLE.findIndex((m) => m.id === mode);
    const next = MODE_CYCLE[(idx + 1) % MODE_CYCLE.length];
    spinGenRef.current += 1;
    const update: Partial<RandomConfig> = {
      mode: next.id,
      lastResult: null,
      jigsawHomeGroups: null,
      jigsawExpertGroups: null,
      jigsawView: 'home',
      lockedNames: [],
      unassignedNames: [],
    };
    updateWidget(widget.id, { config: update });
    setLocalJigsaw(null);
  };

  const setJigsawView = (view: 'home' | 'expert') => {
    if (jigsawView === view) return;
    updateWidget(widget.id, {
      config: { jigsawView: view },
    });
  };

  const renderedHomeGroups: RandomGroup[] | null =
    (Array.isArray(jigsawHomeGroups) && jigsawHomeGroups.length > 0
      ? jigsawHomeGroups
      : null) ??
    localJigsaw?.home ??
    null;
  const renderedExpertGroups: RandomGroup[] | null =
    (Array.isArray(jigsawExpertGroups) && jigsawExpertGroups.length > 0
      ? jigsawExpertGroups
      : null) ??
    localJigsaw?.expert ??
    null;
  const hasJigsawGroups =
    (renderedHomeGroups?.length ?? 0) > 0 ||
    (renderedExpertGroups?.length ?? 0) > 0;

  const groupsFromDisplay = useMemo<RandomGroup[] | null>(() => {
    if (
      Array.isArray(displayResult) &&
      displayResult.length > 0 &&
      typeof displayResult[0] === 'object' &&
      displayResult[0] !== null &&
      'names' in (displayResult[0] as RandomGroup)
    ) {
      return displayResult as RandomGroup[];
    }
    return null;
  }, [displayResult]);

  const currentGroups = useMemo<RandomGroup[] | null>(() => {
    if (mode === 'groups') return groupsFromDisplay ?? placeholderGroups;
    if (mode === 'jigsaw') {
      if (jigsawView === 'expert') {
        return renderedExpertGroups ?? null;
      }
      return renderedHomeGroups ?? placeholderGroups;
    }
    return null;
  }, [
    mode,
    jigsawView,
    groupsFromDisplay,
    renderedHomeGroups,
    renderedExpertGroups,
    placeholderGroups,
  ]);

  const commitGroups = useCallback(
    (
      nextGroups: RandomGroup[],
      extra?: Partial<RandomConfig>,
      recent?: { before: RandomGroup[]; add?: boolean }
    ) => {
      let update: Partial<RandomConfig> = { ...(extra ?? {}) };
      if (mode === 'groups') {
        update = { ...update, lastResult: nextGroups };
        if (avoidRecentPartners && recent) {
          const scope =
            rosterMode === 'class' && activeRoster
              ? `class:${activeRoster.id}`
              : 'custom';
          const newest = (config.recentGroupings ?? [])
            .filter((h) => h.scope === scope)
            .at(-1);
          const key = (gs: { names: string[] }[]) =>
            JSON.stringify(gs.map((g) => [...g.names].sort()));
          const matches = !!newest && key(newest.groups) === key(recent.before);
          update.recentGroupings =
            matches && !recent.add
              ? replaceLastRecentGrouping(
                  config.recentGroupings,
                  scope,
                  nextGroups
                )
              : addRecentGrouping(config.recentGroupings, scope, nextGroups);
        }
        setDisplayResult(nextGroups);
      } else if (mode === 'jigsaw') {
        if (jigsawView === 'expert') {
          update = { ...update, jigsawExpertGroups: nextGroups };
          setLocalJigsaw((prev) =>
            prev ? { ...prev, expert: nextGroups } : null
          );
        } else {
          update = {
            ...update,
            jigsawHomeGroups: nextGroups,
            lastResult: nextGroups,
            jigsawExpertGroups: null,
          };
          setLocalJigsaw({ home: nextGroups, expert: [] });
        }
      }
      updateWidget(widget.id, { config: update });
    },
    [
      mode,
      jigsawView,
      avoidRecentPartners,
      rosterMode,
      activeRoster,
      config.recentGroupings,
      updateWidget,
      widget.id,
    ]
  );

  const handleToggleLock = useCallback(
    (name: string) => {
      const next = toggleLockedName(lockedNames, name);
      updateWidget(widget.id, {
        config: { lockedNames: next },
      });
    },
    [lockedNames, updateWidget, widget.id]
  );

  const handleToggleDone = useCallback(
    (name: string) => {
      const marking = !doneNames.includes(name);
      const next = marking
        ? [...doneNames, name]
        : doneNames.filter((n) => n !== name);
      updateWidget(widget.id, {
        config: { doneNames: next },
      });
      if (marking && name === currentShuffleName(config)) {
        reportHandAction(widget.id, 'next');
      }
    },
    [config, doneNames, updateWidget, widget.id]
  );

  const [isRotating, setIsRotating] = useState(false);
  const rotateAnimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spinTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  const pendingFinishRef = useRef<(() => void) | null>(null);

  const handleRotate = useCallback(() => {
    if (mode !== 'groups') return;
    if (!groupsFromDisplay || groupsFromDisplay.length < 2) {
      addToast(
        t('widgets.random.rotateNeedsTwoGroups', {
          defaultValue: 'Need at least two groups to rotate.',
        }),
        'info'
      );
      return;
    }
    const rotated = rotateGroups(groupsFromDisplay, lockedNames);
    const recent =
      lockedNames.length > 0
        ? { before: groupsFromDisplay, add: true }
        : undefined;
    withViewTransition(() => commitGroups(rotated, undefined, recent));
    if (rotateAnimTimer.current) clearTimeout(rotateAnimTimer.current);
    setIsRotating(true);
    rotateAnimTimer.current = setTimeout(() => setIsRotating(false), 500);
  }, [mode, groupsFromDisplay, lockedNames, commitGroups, addToast, t]);

  useEffect(() => {
    const spinTimers = spinTimersRef.current;
    return () => {
      if (rotateAnimTimer.current) clearTimeout(rotateAnimTimer.current);
      spinTimers.forEach((id) => {
        clearTimeout(id);
        clearInterval(id);
      });
      spinTimers.clear();
      const finish = pendingFinishRef.current;
      pendingFinishRef.current = null;
      finish?.();
    };
  }, []);

  const handleDragStart = useCallback((_event: DragStartEvent) => {
    beginWidgetDrag();
  }, []);

  const handleDragCancel = useCallback(() => {
    endWidgetDrag();
  }, []);

  const handleRenameGroup = useCallback(
    (groupId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed || !groupId || groupId.startsWith('__no_id__:')) return;
      const existing = activeDashboard?.sharedGroups ?? [];
      const idx = existing.findIndex((g) => g.id === groupId);
      let next: SharedGroup[];
      if (idx >= 0) {
        next = existing.map((g, i) =>
          i === idx ? { ...g, name: trimmed } : g
        );
      } else {
        next = [...existing, { id: groupId, name: trimmed }];
      }
      updateDashboard({ sharedGroups: next });
    },
    [activeDashboard?.sharedGroups, updateDashboard]
  );

  const handleChangeGroupColor = useCallback(
    (groupId: string, color: string | null) => {
      if (!groupId || groupId.startsWith('__no_id__:')) return;
      const existing = activeDashboard?.sharedGroups ?? [];
      const idx = existing.findIndex((g) => g.id === groupId);
      let next: SharedGroup[];
      if (idx >= 0) {
        next = existing.map((g, i) => {
          if (i !== idx) return g;
          if (color) return { ...g, color };
          const { color: _drop, ...rest } = g;
          return rest;
        });
      } else if (color) {
        next = [...existing, { id: groupId, name: '', color }];
      } else {
        return;
      }
      updateDashboard({ sharedGroups: next });
    },
    [activeDashboard?.sharedGroups, updateDashboard]
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      endWidgetDrag();
      const { active, over } = event;
      if (!over) return;
      const data = active.data.current as
        { name?: string; sourceZoneId?: string } | undefined;
      const name = data?.name;
      const sourceZoneId = data?.sourceZoneId;
      if (!name || !sourceZoneId) return;

      const rawTargetId = String(over.id);
      let targetZoneId: string;
      if (rawTargetId.startsWith('group:')) {
        targetZoneId = rawTargetId.slice('group:'.length);
      } else if (rawTargetId.startsWith('shuffle-row:')) {
        targetZoneId = rawTargetId;
      } else if (rawTargetId === 'shuffle-list') {
        targetZoneId = 'shuffle-list';
      } else {
        return;
      }
      if (sourceZoneId === targetZoneId) return;

      if (mode === 'shuffle') {
        const current = Array.isArray(displayResult)
          ? [...(displayResult as string[])]
          : [];
        const filtered = current.filter((n) => n !== name);
        let nextShuffle = filtered;

        if (targetZoneId.startsWith('shuffle-row:')) {
          const targetIdx = parseInt(
            targetZoneId.slice('shuffle-row:'.length),
            10
          );
          const clamped = Math.max(
            0,
            Math.min(
              filtered.length,
              Number.isFinite(targetIdx) ? targetIdx : filtered.length
            )
          );
          nextShuffle = [
            ...filtered.slice(0, clamped),
            name,
            ...filtered.slice(clamped),
          ];
        } else if (targetZoneId === 'shuffle-list') {
          nextShuffle = [...filtered, name];
        }

        setDisplayResult(nextShuffle);
        updateWidget(widget.id, {
          config: {
            lastResult: nextShuffle,
          },
        });
        return;
      }

      if (!currentGroups) return;
      const nextGroups = moveNameToGroup(currentGroups, name, targetZoneId);
      commitGroups(nextGroups, undefined, { before: currentGroups });
    },
    [mode, currentGroups, displayResult, commitGroups, updateWidget, widget.id]
  );

  const handleSendToScoreboard = () => {
    const rawResult = displayResult;
    let groups: RandomGroup[] | null = null;

    if (Array.isArray(rawResult) && rawResult.length > 0) {
      const first = rawResult[0];
      if (
        typeof first === 'object' &&
        first !== null &&
        'names' in (first as RandomGroup)
      ) {
        groups = rawResult as RandomGroup[];
      }
      // Case B: Legacy string[][] shape – convert to RandomGroup[]
      else if (Array.isArray(first)) {
        const stringGroups = rawResult as string[][];
        groups = stringGroups.map((names): RandomGroup => ({ names }));
      }
    }

    if (!groups || groups.length === 0) {
      return;
    }

    const boardWidgets = activeDashboard?.widgets ?? [];
    if (connectionsOn && boardWidgets.some((w) => w.id === widget.id)) {
      connectScoreboard(groups);
      return;
    }

    const newTeams: ScoreboardTeam[] = groups.map((group, index) => {
      const look = defaultGroupLook(index);
      let name = look.name;
      let color: string = look.color;
      if (group.id && activeDashboard?.sharedGroups) {
        const shared = activeDashboard.sharedGroups.find(
          (g) => g.id === group.id
        );
        if (shared) {
          if (shared.name?.trim() && !isPlainGroupName(shared.name, index)) {
            name = shared.name;
          }
          if (shared.color) color = shared.color;
        }
      }

      return {
        id: crypto.randomUUID(),
        name,
        score: 0,
        color,
        linkedGroupId: group.id,
      };
    });

    const existingScoreboard = activeDashboard?.widgets.find(
      (w) => w.type === 'scoreboard'
    );

    if (existingScoreboard) {
      updateWidget(existingScoreboard.id, {
        config: {
          ...existingScoreboard.config,
          teams: newTeams,
        },
      });
      addToast(
        t('widgets.random.scoreboardUpdated', { count: newTeams.length }),
        'success'
      );
    } else {
      addWidget('scoreboard', {
        config: {
          teams: newTeams,
        },
      });
      addToast(
        t('widgets.random.scoreboardCreated', { count: newTeams.length }),
        'success'
      );
    }
  };

  const connectScoreboard = (groups: RandomGroup[]) => {
    const widgets = activeDashboard?.widgets ?? [];
    const connections = activeDashboard?.connections;
    const followers = followerIds(connections, widgets, widget.id);
    const scoreboards = widgets.filter((w) => w.type === 'scoreboard');
    const linked = scoreboards.find((w) => followers.includes(w.id));
    const target =
      linked ??
      scoreboards.find(
        (w) => !followLeaderId(connections, widgets, w.id, 'teams')
      );
    const teams = teamsFromGroups(
      groups,
      activeDashboard?.sharedGroups,
      (linked?.config as ScoreboardConfig | undefined)?.teams ?? [],
      (count) => defaultGroupLook(count - 1).name,
      (i) => defaultGroupLook(i).color
    );
    const scoreboardId = target?.id ?? crypto.randomUUID();
    if (target) {
      updateWidget(target.id, {
        config: { ...target.config, teams, ...(!linked && { history: [] }) },
      });
    } else {
      addWidget('scoreboard', {
        id: scoreboardId,
        x: widget.x + widget.w + 20,
        y: widget.y,
        config: { teams },
      });
    }
    if (!linked) {
      updateDashboard({
        connections: [
          ...(getCanvasState().activeDashboard?.connections ?? []),
          {
            id: crypto.randomUUID(),
            kind: 'follow',
            leaderId: widget.id,
            followerId: scoreboardId,
          },
        ],
      });
    }
    addToast(
      t(
        target
          ? 'widgets.random.scoreboardUpdated'
          : 'widgets.random.scoreboardCreated',
        { count: teams.length }
      ),
      'success'
    );
  };

  const collectPriorGroupIds = (): Set<string> => {
    const ids = new Set<string>();
    const fields: unknown[] = [
      config.lastResult,
      config.jigsawHomeGroups,
      config.jigsawExpertGroups,
    ];
    for (const field of fields) {
      if (!Array.isArray(field)) continue;
      for (const item of field) {
        if (
          item &&
          typeof item === 'object' &&
          'id' in item &&
          typeof (item as RandomGroup).id === 'string' &&
          (item as RandomGroup).id
        ) {
          ids.add((item as RandomGroup).id as string);
        }
      }
    }
    return ids;
  };

  const handlePick = async () => {
    if (students.length === 0) return;
    if (rosterMode === 'class' && !rosterPinned && activeRoster) {
      updateWidget(widget.id, { config: { rosterId: activeRoster.id } });
    }
    if (spinningRef.current) return;
    spinningRef.current = true;
    const endSpin = () => {
      spinningRef.current = false;
      setIsSpinning(false);
    };
    const timers = spinTimersRef.current;
    const schedule = (fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };
    const scheduleFinal = (fn: () => void, ms: number) => {
      const run = () => {
        pendingFinishRef.current = null;
        fn();
      };
      pendingFinishRef.current = run;
      schedule(run, ms);
    };
    const repeat = (fn: () => void, ms: number) => {
      const id = setInterval(fn, ms);
      timers.add(id);
      return () => {
        clearInterval(id);
        timers.delete(id);
      };
    };

    const ctx = getAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch (e) {
        logError('RandomWidget.audioResume', e, { widgetId: widget.id });
      }
    }

    setIsSpinning(true);

    const performUpdate = (
      result: string | string[] | string[][] | RandomGroup[],
      remaining?: string[],
      nextUnassignedNames?: string[],
      extra?: Partial<RandomConfig>
    ) => {
      try {
        let syncResult = result;

        if (mode === 'groups' && Array.isArray(result) && result.length > 0) {
          if (Array.isArray(result[0])) {
            syncResult = (result as string[][]).map((names) => ({
              names,
              id: crypto.randomUUID(),
            }));
          }
          // If it is already RandomGroup[] (has .names), we keep it
        }

        if (
          mode === 'groups' &&
          Array.isArray(syncResult) &&
          syncResult.length > 0 &&
          typeof syncResult[0] === 'object' &&
          'id' in syncResult[0]
        ) {
          const groups = syncResult as RandomGroup[];
          const newSharedGroups: SharedGroup[] = groups.map((g, i) => ({
            id: g.id ?? '',
            name: defaultRandomGroupName(i, true),
          }));

          const existing = (activeDashboardRef.current?.sharedGroups ?? []).map(
            (sg) => {
              const i = groups.findIndex((g) => g.id === sg.id);
              return i >= 0 && isPlainGroupName(sg.name, i)
                ? { ...sg, name: defaultRandomGroupName(i, true) }
                : sg;
            }
          );
          const renamed = existing.some(
            (sg, i) => sg !== activeDashboardRef.current?.sharedGroups?.[i]
          );
          const newIdSet = new Set(
            newSharedGroups.map((g) => g.id).filter(Boolean)
          );
          const dropIds = collectPriorGroupIds();
          const filtered = existing.filter(
            (g) => !dropIds.has(g.id) || newIdSet.has(g.id)
          );
          const uniqueNew = newSharedGroups.filter(
            (n) => n.id && !filtered.some((e) => e.id === n.id)
          );

          if (
            renamed ||
            uniqueNew.length > 0 ||
            filtered.length !== existing.length
          ) {
            updateDashboard({ sharedGroups: [...filtered, ...uniqueNew] });
          }
        }

        const updates: Partial<RandomConfig> = {
          ...extra,
          lastResult: syncResult as string | string[] | RandomGroup[],
        };
        if (remaining) {
          updates.remainingStudents = remaining;
        }
        if (nextUnassignedNames) {
          updates.unassignedNames = nextUnassignedNames;
        }

        updateWidget(widget.id, { config: updates });

        const liveDashboard = activeDashboardRef.current;
        if (
          autoStartTimer &&
          useLegacyRef.current &&
          liveDashboard &&
          mode === 'single'
        ) {
          const timeWidget = liveDashboard.widgets.find(
            (w) => w.type === 'time-tool'
          );

          if (timeWidget) {
            const timeConfig = timeWidget.config as TimeToolConfig;
            if (!timeConfig.isRunning) {
              updateWidget(timeWidget.id, {
                config: timeToolClockReducer(timeConfig, {
                  type: 'restart',
                  now: Date.now(),
                }),
              });
            }
          }
        }
      } catch (err) {
        logError('RandomWidget.pickSync', err, { widgetId: widget.id });
      }
    };

    if (mode === 'single') {
      let pool = remainingStudents.filter((s) => students.includes(s));
      let candidates = pool;
      if (pool.length === 0) {
        pool = [...students];
        const lastWinner =
          typeof config.lastResult === 'string' ? config.lastResult : null;
        const fresh = pool.filter((s) => s !== lastWinner);
        candidates = fresh.length > 0 ? fresh : pool;
      }

      const winnerName = candidates[getRandomInt(candidates.length)];
      const winnerIndexInPool = pool.indexOf(winnerName);
      const nextRemaining = pool.filter((_, i) => i !== winnerIndexInPool);
      const finish = () => {
        pendingFinishRef.current = null;
        performUpdate(winnerName, nextRemaining);
      };
      pendingFinishRef.current = finish;

      if (visualStyle !== 'wheel' && prefersReducedMotion()) {
        setDisplayResult(winnerName);
        if (soundEnabledRef.current) playWinner();
        endSpin();
        finish();
      } else if (visualStyle === 'flash') {
        let count = 0;
        const stop = repeat(() => {
          const liveStudents = studentsRef.current;
          const randomName =
            liveStudents[Math.floor(Math.random() * liveStudents.length)];
          setDisplayResult(randomName);
          if (soundEnabledRef.current) playTick(150 + Math.random() * 50);
          count++;
          if (count > 20) {
            stop();
            setDisplayResult(winnerName);
            if (soundEnabledRef.current) playWinner();
            endSpin();
            finish();
          }
        }, 80);
      } else if (visualStyle === 'wheel') {
        const extraSpins = 5;
        let winnerIndex = students.indexOf(winnerName);
        if (winnerIndex === -1) winnerIndex = 0;

        const segmentAngle = 360 / students.length;
        const targetRotation =
          rotation +
          360 * extraSpins +
          (360 - (winnerIndex * segmentAngle + segmentAngle / 2)) -
          (rotation % 360);

        setRotation(targetRotation);

        const duration = prefersReducedMotion() ? 0 : 4000;
        const startTime = Date.now();

        const tickSequence = (count: number) => {
          const elapsed = Date.now() - startTime;
          if (elapsed >= duration) {
            setDisplayResult(winnerName);
            if (soundEnabledRef.current) playWinner();
            endSpin();
            finish();
            return;
          }
          if (soundEnabledRef.current) playTick(150);
          const progress = elapsed / duration;
          const nextInterval = 50 + Math.pow(progress, 2) * 400;
          schedule(() => {
            tickSequence(count + 1);
          }, nextInterval);
        };
        tickSequence(0);
      } else if (visualStyle === 'slots') {
        let count = 0;
        const max = 25;
        const stop = repeat(() => {
          const liveStudents = studentsRef.current;
          const randomName =
            liveStudents[Math.floor(Math.random() * liveStudents.length)];
          setDisplayResult(randomName);
          if (soundEnabledRef.current) playTick(150, 0.05);
          count++;
          if (count > max) {
            stop();
            setDisplayResult(winnerName);
            if (soundEnabledRef.current) playWinner();
            endSpin();
            finish();
          }
        }, 100);
      }
    } else if (mode === 'jigsaw') {
      const myGen = ++spinGenRef.current;
      scheduleFinal(() => {
        if (myGen !== spinGenRef.current) {
          endSpin();
          return;
        }
        const lockedSet = new Set(lockedNames);
        const includeName = (name: string) => !lockedSet.has(name);
        const existingHome = renderedHomeGroups;
        const useLockPath =
          lockedSet.size > 0 &&
          Array.isArray(existingHome) &&
          existingHome.length > 0;

        const preserveHomeIds = (gs: RandomGroup[]): RandomGroup[] => {
          if (!Array.isArray(existingHome)) return gs;
          return gs.map((g, i) => ({
            ...g,
            id: existingHome[i]?.id ?? g.id,
          }));
        };

        let homeGroups: RandomGroup[];
        if (rosterMode === 'class' && activeRoster) {
          const poolStudents = presentClassStudents.filter((s) =>
            includeName(`${s.firstName} ${s.lastName}`.trim())
          );
          const targetCount = useLockPath
            ? existingHome.length
            : displayNumHomeGroups;
          const { groups, unsatisfied } =
            !useLockPath && lockedCohorts.length > 0
              ? makeGroupsWithLockedCohorts({
                  students: poolStudents,
                  lockedCohorts,
                  numGroups: targetCount,
                })
              : makeRestrictedGroupsByCount(poolStudents, targetCount);
          homeGroups = useLockPath
            ? mergeLockedWithFresh({
                currentGroups: existingHome,
                lockedNames,
                freshGroups: groups,
              })
            : lockedCohorts.length > 0
              ? groups
              : preserveHomeIds(groups);
          if (unsatisfied > 0) {
            addToast(
              t('widgets.random.restrictionsUnsatisfied', {
                defaultValue:
                  "Couldn't satisfy all restrictions — try again or adjust group size.",
              }),
              'warning'
            );
          }
        } else {
          const pool = students.filter(includeName);
          const targetCount = useLockPath
            ? existingHome.length
            : displayNumHomeGroups;
          const fresh = makeNameGroupsByCount(pool, targetCount);
          homeGroups = useLockPath
            ? mergeLockedWithFresh({
                currentGroups: existingHome,
                lockedNames,
                freshGroups: fresh,
              })
            : preserveHomeIds(fresh);
        }
        const numExpertGroups =
          configNumExpertGroups ??
          Math.max(2, Math.ceil(homeGroups.length / 2));
        const expertGroups = makeJigsawExpertGroups(
          homeGroups,
          numExpertGroups
        );

        if (homeGroups.length < 2) {
          addToast(
            t('widgets.random.jigsawNeedsMultipleGroups', {
              defaultValue:
                'Jigsaw needs at least 2 students to form home groups — add more students.',
            }),
            'warning'
          );
        } else if (
          configNumHomeGroups != null &&
          homeGroups.length < configNumHomeGroups
        ) {
          addToast(
            t('widgets.random.homeGroupCountReduced', {
              count: homeGroups.length,
              requested: configNumHomeGroups,
              defaultValue:
                'Only {{count}} home groups fit this class — lower the Number of Home Groups setting or add more students.',
            }),
            'warning'
          );
        } else if (
          configNumExpertGroups != null &&
          expertGroups.length < configNumExpertGroups
        ) {
          addToast(
            t('widgets.random.expertGroupCountReduced', {
              count: expertGroups.length,
              requested: configNumExpertGroups,
              defaultValue:
                'Only {{count}} expert groups fit this class — lower the Number of Expert Groups setting or add more students.',
            }),
            'warning'
          );
        }

        if (soundEnabledRef.current) playWinner();
        withViewTransition(() => {
          setLocalJigsaw({ home: homeGroups, expert: expertGroups });
          setDisplayResult(homeGroups);
          endSpin();
        });

        try {
          const newHomeShared: SharedGroup[] = homeGroups.map((g, i) => ({
            id: g.id ?? '',
            name: `Home Group ${i + 1}`,
          }));
          const newExpertShared: SharedGroup[] = expertGroups.map((g, i) => ({
            id: g.id ?? '',
            name: `Expert Group ${i + 1}`,
          }));
          const existing = activeDashboardRef.current?.sharedGroups ?? [];
          const newIdSet = new Set(
            [...newHomeShared, ...newExpertShared]
              .map((g) => g.id)
              .filter(Boolean)
          );
          const dropIds = collectPriorGroupIds();
          const filtered = existing.filter(
            (g) => !dropIds.has(g.id) || newIdSet.has(g.id)
          );
          const uniqueNew = [...newHomeShared, ...newExpertShared].filter(
            (n) => n.id && !filtered.some((e) => e.id === n.id)
          );
          if (uniqueNew.length > 0 || filtered.length !== existing.length) {
            updateDashboard({ sharedGroups: [...filtered, ...uniqueNew] });
          }

          const update: Partial<RandomConfig> = {
            jigsawHomeGroups: homeGroups,
            jigsawExpertGroups: expertGroups,
            jigsawView: 'home',
            lastResult: homeGroups,
            unassignedNames: [],
          };
          updateWidget(widget.id, { config: update });
        } catch (err) {
          logError('RandomWidget.jigsawSync', err, { widgetId: widget.id });
        }
      }, 500);
    } else {
      const myGen = ++spinGenRef.current;
      scheduleFinal(() => {
        if (myGen !== spinGenRef.current) {
          endSpin();
          return;
        }
        const lockedSet = new Set(lockedNames);
        const includeName = (name: string) => !lockedSet.has(name);

        let result: string[] | RandomGroup[];
        let groupsExtra: Partial<RandomConfig> | undefined;
        if (mode === 'shuffle') {
          const existing =
            Array.isArray(displayResult) &&
            displayResult.length > 0 &&
            typeof displayResult[0] === 'string'
              ? (displayResult as string[])
              : null;
          if (existing && lockedSet.size > 0) {
            result = shuffleWithLocks(existing, lockedNames);
          } else {
            result = shuffleArray(students);
          }
        } else {
          const existingGroups = groupsFromDisplay;
          const recentScope =
            rosterMode === 'class' && activeRoster
              ? `class:${activeRoster.id}`
              : 'custom';
          const storedRecent = avoidRecentPartners
            ? (config.recentGroupings ?? []).filter(
                (h) => h.scope === recentScope
              )
            : [];
          const recentHistory: RecentGrouping[] =
            storedRecent.length > 0 || !existingGroups
              ? storedRecent
              : [{ scope: recentScope, groups: existingGroups }];
          const best = <T extends { groups: RandomGroup[] }>(
            make: () => T & { unsatisfied?: number }
          ): T =>
            avoidRecentPartners
              ? makeAvoidingRecent(make, recentHistory)
              : make();
          const useLockPath =
            lockedSet.size > 0 &&
            Array.isArray(existingGroups) &&
            existingGroups.length > 0;

          const preserveIds = (gs: RandomGroup[]): RandomGroup[] => {
            if (!Array.isArray(existingGroups)) return gs;
            return gs.map((g, i) => ({
              ...g,
              id: existingGroups[i]?.id ?? g.id,
            }));
          };

          if (rosterMode === 'class' && activeRoster) {
            const poolStudents = presentClassStudents.filter((s) =>
              includeName(`${s.firstName} ${s.lastName}`.trim())
            );
            if (useLockPath) {
              const targetCount = existingGroups.length;
              const { groups: merged, unsatisfied } = best(() => {
                const fresh = makeRestrictedGroupsByCount(
                  poolStudents,
                  targetCount
                );
                return {
                  groups: mergeLockedWithFresh({
                    currentGroups: existingGroups,
                    lockedNames,
                    freshGroups: fresh.groups,
                  }),
                  unsatisfied: fresh.unsatisfied,
                };
              });
              result = merged;
              if (unsatisfied > 0) {
                addToast(
                  t('widgets.random.restrictionsUnsatisfied', {
                    defaultValue:
                      "Couldn't satisfy all restrictions — try again or adjust group size.",
                  }),
                  'warning'
                );
              }
            } else if (lockedCohorts.length > 0) {
              const { groups, unsatisfied, lockConflicts } = best(() =>
                makeGroupsWithLockedCohorts({
                  students: poolStudents,
                  lockedCohorts,
                  ...(groupCountMode
                    ? { numGroups: displayNumGroups }
                    : { groupSize }),
                })
              );
              result = groups;
              if (lockConflicts > 0) {
                addToast(
                  t('widgets.random.lockedGroupOverridesKeepApart', {
                    defaultValue:
                      'Kept a locked group together even though it holds students set to stay apart.',
                  }),
                  'warning'
                );
              }
              if (unsatisfied > 0) {
                addToast(
                  t('widgets.random.restrictionsUnsatisfied', {
                    defaultValue:
                      "Couldn't satisfy all restrictions — try again or adjust group size.",
                  }),
                  'warning'
                );
              }
            } else {
              const { groups, unsatisfied } = best(() =>
                groupCountMode
                  ? makeRestrictedGroupsByCount(poolStudents, displayNumGroups)
                  : makeRestrictedGroups(poolStudents, groupSize)
              );
              result = preserveIds(groups);
              if (unsatisfied > 0) {
                addToast(
                  t('widgets.random.restrictionsUnsatisfied', {
                    defaultValue:
                      "Couldn't satisfy all restrictions — try again or adjust group size.",
                  }),
                  'warning'
                );
              }
            }
          } else {
            if (useLockPath) {
              const targetCount = existingGroups.length;
              const unlockedPool = students.filter((n) => !lockedSet.has(n));
              result = best(() => ({
                groups: mergeLockedWithFresh({
                  currentGroups: existingGroups,
                  lockedNames,
                  freshGroups: makeNameGroupsByCount(unlockedPool, targetCount),
                }),
              })).groups;
            } else {
              result = preserveIds(
                best(() => ({
                  groups: groupCountMode
                    ? makeNameGroupsByCount(students, displayNumGroups)
                    : makeNameGroups(students, groupSize),
                })).groups
              );
            }
          }
          if (avoidRecentPartners) {
            groupsExtra = {
              recentGroupings: addRecentGrouping(
                config.recentGroupings,
                recentScope,
                result
              ),
            };
          }
          if (
            groupCountMode &&
            !useLockPath &&
            result.length < displayNumGroups
          ) {
            addToast(
              t('widgets.random.groupCountReduced', {
                count: result.length,
                defaultValue:
                  'Only {{count}} groups fit this class — lower the number of groups or add more students.',
              }),
              'warning'
            );
          }
        }
        if (soundEnabledRef.current) playWinner();
        withViewTransition(() => {
          setDisplayResult(result);
          endSpin();
          performUpdate(result, undefined, [], groupsExtra);
        });
      }, 500);
    }
  };

  const handlePickByHand = () => {
    if (mode !== 'shuffle') reportHandAction(widget.id, 'next');
    void handlePick();
  };

  const handlePickRef = useRef(handlePick);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  handlePickRef.current = handlePick;

  useEffect(() => {
    if (
      config.externalTrigger &&
      config.externalTrigger > lastExternalTriggerRef.current
    ) {
      lastExternalTriggerRef.current = config.externalTrigger;
      if (!isSpinning) {
        void claimTrigger(config.externalTrigger).then((won) => {
          if (won) void handlePickRef.current();
        });
      }
    }
  }, [config.externalTrigger, isSpinning, claimTrigger]);

  const maxWordLength = useMemo(
    () =>
      shownStudents
        .flatMap((name) => name.trim().split(/[ \t\n\r\f\v]+/))
        .reduce((maxLen, word) => Math.max(maxLen, word.length), 0),
    [shownStudents]
  );

  const displayedWordLength = useMemo(() => {
    if (typeof shownResult !== 'string' || shownResult.length === 0) {
      return 0;
    }
    return shownResult
      .trim()
      .split(/[ \t\n\r\f\v]+/)
      .reduce((maxLen, word) => Math.max(maxLen, word.length), 0);
  }, [shownResult]);
  const resFontSize = useMemo(() => {
    if (maxWordLength === 0 && displayedWordLength === 0 && !isSpinning) {
      return 'min(26cqw, 20cqh)';
    }
    let effectiveLength: number;
    if (isSpinning) {
      effectiveLength = maxWordLength > 0 ? maxWordLength : PLACEHOLDER_LENGTH;
    } else if (displayedWordLength > 0) {
      effectiveLength = displayedWordLength;
    } else {
      effectiveLength = PLACEHOLDER_LENGTH;
    }
    const cqwValue = Math.min(
      80,
      Math.max(4, Math.round(75 / effectiveLength))
    );
    return `min(${cqwValue}cqw, 60cqh)`;
  }, [isSpinning, displayedWordLength, maxWordLength]);

  const renderSinglePick = () => {
    if (visualStyle === 'wheel' && students.length > 0) {
      const wheelSize = Math.min(widget.w * 0.95, widget.h * 0.8);

      return (
        <RandomWheel
          students={shownStudents}
          rotation={rotation}
          wheelSize={wheelSize}
          displayResult={shownResult as string | string[] | string[][] | null}
          isSpinning={isSpinning}
          resultFontSize={resFontSize}
        />
      );
    }

    if (visualStyle === 'slots') {
      return (
        <RandomSlots
          displayResult={shownResult as string | string[] | string[][] | null}
          fontSize={resFontSize}
          slotHeight={widget.h * 0.5}
        />
      );
    }

    return (
      <RandomFlash
        displayResult={shownResult as string | string[] | string[][] | null}
        isSpinning={isSpinning}
        fontSize={resFontSize}
      />
    );
  };

  const absentModal =
    activeRoster && rosterMode === 'class' ? (
      <AbsentStudentsModal
        isOpen={absentModalOpen}
        onClose={() => setAbsentModalOpen(false)}
        roster={activeRoster}
      />
    ) : null;

  if (students.length === 0) {
    const everyoneAbsent =
      rosterMode === 'class' &&
      activeRoster &&
      activeRoster.students.length > 0 &&
      absentCount >= activeRoster.students.length;

    const noClass = rosterMode === 'class' && !activeRoster;
    const noClasses = noClass && rosters.length === 0;

    const emptyTitle = everyoneAbsent
      ? t('widgets.random.everyoneAbsentTitle', {
          defaultValue: 'Everyone Absent Today',
        })
      : noClasses
        ? t('widgets.random.noClassesTitle', { defaultValue: 'No classes yet' })
        : noClass
          ? t('widgets.random.noClassTitle', {
              defaultValue: 'No class selected',
            })
          : t('widgets.random.noNamesTitle', {
              defaultValue: 'No names yet',
            });

    const emptySubtitle = everyoneAbsent
      ? undefined
      : noClasses
        ? t('widgets.random.noClassesSubtitle', {
            defaultValue: 'Add a class in Classes first.',
          })
        : noClass
          ? undefined
          : t('widgets.random.noNamesSubtitle', {
              defaultValue: 'Open settings to add student names.',
            });

    const emptyAction = noClass ? (
      noClasses || widget.isLocked ? undefined : (
        <SelectClassButton
          anchor={tourAttr('random.select-class', widget.id, widget.type)}
          onSelect={(rosterId) => handleSelectClass(rosterId, null)}
        />
      )
    ) : everyoneAbsent ? (
      <Button
        {...tourAttr('random.show-absent', widget.id, widget.type)}
        onClick={() => setAbsentModalOpen(true)}
        type="button"
        textCase="sentence"
        size="sm"
        shape="pill"
        style={{
          gap: 'min(8px, 2cqmin)',
          padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
          fontSize: 'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <UserX
          style={{
            width: 'min(14px, 3.5cqmin)',
            height: 'min(14px, 3.5cqmin)',
          }}
        />
        {t('widgets.random.updateAttendance', {
          defaultValue: 'Update attendance',
        })}
      </Button>
    ) : undefined;

    return (
      <>
        <ScaledEmptyState
          icon={Users}
          title={emptyTitle}
          subtitle={emptySubtitle}
          action={emptyAction}
          iconClassName="text-slate-400 opacity-20"
        />
        {absentModal}
      </>
    );
  }

  return (
    <>
      <WidgetLayout
        padding="p-0"
        header={
          <div
            className="flex justify-between items-center w-full"
            style={{
              padding:
                'clamp(4px, 1.5cqmin, 12px) clamp(8px, 2.5cqmin, 20px) 0',
              paddingRight: clearConnectionTab('clamp(8px, 2.5cqmin, 20px)'),
            }}
          >
            <div
              className="flex items-center min-w-0"
              style={{ gap: 'clamp(6px, 2cqmin, 14px)' }}
            >
              {/* Mode chip + inline counter sit in one rounded shell, but the
                  counter is a sibling of the actual cycle button, not a
                  child — taps on "N Left" must NOT cycle the mode. The
                  shared shell is a styled wrapper, the button only spans
                  icon+label. */}
              <div
                className={`flex items-center min-w-0 rounded-xl bg-white border border-slate-200 ${
                  isSpinning ? 'opacity-50' : ''
                } transition-opacity`}
                style={{
                  gap: 'clamp(6px, 1.5cqmin, 10px)',
                  padding:
                    'clamp(min(6px, 3cqmin), 1.5cqmin, 10px) clamp(min(10px, 5cqmin), 2.5cqmin, 18px)',
                  minHeight: 'clamp(min(32px, 24cqmin), 8cqmin, 48px)',
                }}
              >
                <button
                  type="button"
                  onClick={cycleMode}
                  disabled={isSpinning}
                  {...tourAttr('random.mode', widget.id, widget.type)}
                  className="flex items-center min-w-0 bg-transparent border-0 p-0 m-0 hover:opacity-80 transition-opacity cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-brand-blue-primary focus-visible:outline-offset-2 rounded-sm"
                  style={{ gap: 'clamp(6px, 1.5cqmin, 10px)' }}
                  aria-label={
                    mode === 'single' && remainingStudents.length > 0
                      ? t('widgets.random.modeChipAriaWithCount', {
                          mode: currentModeLabel,
                          count: remainingStudents.length,
                          defaultValue:
                            'Operation mode: {{mode}}. {{count}} students left.',
                        })
                      : t('widgets.random.modeChipAria', {
                          mode: currentModeLabel,
                          defaultValue: 'Operation mode: {{mode}}',
                        })
                  }
                  title={t('widgets.random.modeChipTitle', {
                    mode: currentModeLabel,
                    defaultValue: 'Mode: {{mode}} — click to cycle',
                  })}
                >
                  <ModeIcon
                    className="text-brand-blue-primary shrink-0"
                    style={{
                      width: 'clamp(14px, 4cqmin, 22px)',
                      height: 'clamp(14px, 4cqmin, 22px)',
                    }}
                  />
                  <SectionLabel
                    as="span"
                    size="inherit"
                    weight="black"
                    tone="brand"
                    block={false}
                    className="truncate min-w-0"
                    style={{
                      fontSize:
                        'calc(clamp(min(13px, 10cqmin), 3.5cqmin, 18px) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {currentModeLabel}
                  </SectionLabel>
                </button>
                {mode === 'single' && remainingStudents.length > 0 && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-brand-blue-primary opacity-40 select-none shrink-0"
                      style={{
                        fontSize:
                          'calc(clamp(11px, 2.8cqmin, 14px) * var(--widget-text-scale, 1))',
                      }}
                    >
                      ·
                    </span>
                    <SectionLabel
                      as="span"
                      size="inherit"
                      weight="black"
                      tracking="wide"
                      block={false}
                      className="tabular-nums shrink-0"
                      style={{
                        fontSize:
                          'calc(clamp(11px, 2.8cqmin, 14px) * var(--widget-text-scale, 1))',
                      }}
                    >
                      {remainingStudents.length} Left
                    </SectionLabel>
                  </>
                )}
              </div>
              {mode === 'single' && (
                <button
                  {...tourAttr('random.reset', widget.id, widget.type)}
                  onClick={handleReset}
                  disabled={
                    isSpinning ||
                    (remainingStudents.length === 0 && !displayResult)
                  }
                  className="shrink-0 hover:bg-slate-100 rounded-full text-slate-400 hover:text-brand-blue-primary transition-all disabled:opacity-30"
                  style={{ padding: 'clamp(min(6px, 3cqmin), 2cqmin, 14px)' }}
                  title="Reset student pool"
                >
                  <RotateCcw
                    style={{
                      width: 'clamp(14px, 4cqmin, 28px)',
                      height: 'clamp(14px, 4cqmin, 28px)',
                    }}
                  />
                </button>
              )}
            </div>
            <div
              className="flex items-center shrink-0"
              style={{ gap: 'clamp(6px, 1.5cqmin, 10px)' }}
            >
              <RandomClassContextButton
                roster={activeRoster}
                rosterMode={rosterMode}
                onSelectClass={handleSelectClass}
                onOpenAbsentModal={() => setAbsentModalOpen(true)}
                widgetId={widget.id}
                {...(rosterGroupsEnabled
                  ? {
                      poolGroupId: rosterPoolGroupId,
                      onSelectPoolGroup: handleSelectPoolGroup,
                    }
                  : {})}
              />
            </div>
          </div>
        }
        content={
          mode === 'single' ? (
            <div className="flex-1 flex flex-col w-full h-full self-stretch min-h-0 overflow-hidden items-center justify-center">
              {renderSinglePick()}
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={pointerWithin}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={handleDragCancel}
            >
              <div className="flex-1 flex flex-col w-full h-full self-stretch min-h-0 overflow-hidden">
                <div
                  className="w-full flex-1 min-h-0 flex flex-col"
                  style={{
                    padding: 'clamp(6px, 1.5cqmin, 12px) min(8px, 2cqmin) 0',
                  }}
                >
                  {mode === 'jigsaw' ? (
                    <RandomGroups
                      displayResult={
                        jigsawView === 'expert'
                          ? renderedExpertGroups
                          : (renderedHomeGroups ?? placeholderGroups)
                      }
                      sharedGroups={activeDashboard?.sharedGroups}
                      groupNamePrefix={
                        jigsawView === 'expert' ? 'Expert Group' : 'Home Group'
                      }
                      editable
                      lockedNames={lockedNames}
                      onToggleLock={handleToggleLock}
                      onRenameGroup={handleRenameGroup}
                      onChangeGroupColor={handleChangeGroupColor}
                      groupControls={groupControls}
                      formatName={formatName}
                      textScale={resolveBaseTextScale(widget.baseTextSize)}
                    />
                  ) : mode === 'shuffle' ? (
                    <ShuffleList
                      names={
                        Array.isArray(displayResult) &&
                        (displayResult.length === 0 ||
                          !Array.isArray(displayResult[0])) &&
                        (displayResult.length === 0 ||
                          typeof displayResult[0] === 'string')
                          ? (displayResult as string[])
                          : []
                      }
                      lockedNames={lockedNames}
                      onToggleLock={handleToggleLock}
                      doneNames={doneNames}
                      onToggleDone={handleToggleDone}
                      rowStyle={config.rowStyle}
                      cardColor={config.cardColor}
                      cardOpacity={config.cardOpacity}
                      fontColor={config.fontColor}
                      textScale={resolveBaseTextScale(widget.baseTextSize)}
                      currentName={currentName}
                      formatName={formatName}
                    />
                  ) : (
                    <RandomGroups
                      displayResult={groupsFromDisplay ?? placeholderGroups}
                      sharedGroups={activeDashboard?.sharedGroups}
                      editable
                      lockedNames={lockedNames}
                      onToggleLock={handleToggleLock}
                      onRenameGroup={handleRenameGroup}
                      onChangeGroupColor={handleChangeGroupColor}
                      groupControls={groupControls}
                      groupLooks
                      formatName={formatName}
                      textScale={resolveBaseTextScale(widget.baseTextSize)}
                    />
                  )}
                </div>
              </div>
            </DndContext>
          )
        }
        footer={
          mode === 'jigsaw' && hasJigsawGroups ? (
            <div
              className="w-full flex items-stretch"
              style={{
                padding: 'clamp(6px, 1.5cqmin, 14px) clamp(8px, 2cqmin, 16px)',
                gap: 'clamp(6px, 1.5cqmin, 12px)',
              }}
            >
              <GroupSizeStepper
                tourField="expert"
                value={displayNumExpertGroups}
                onChange={setNumExpertGroups}
                label={t('widgets.random.expertLabelShort', {
                  defaultValue: 'EXPERT',
                })}
                title={t('widgets.random.expertGroupCount', {
                  defaultValue: 'Number of Expert Groups',
                })}
              />
              <Button
                variant={jigsawView === 'expert' ? 'primary' : 'secondary'}
                shape="pill"
                size="md"
                {...tourFieldAttr('random.jigsaw-view', 'random', 'expert')}
                onClick={() => setJigsawView('expert')}
                disabled={jigsawView === 'expert'}
                aria-pressed={jigsawView === 'expert'}
                aria-label={t('widgets.random.launchJigsaw', {
                  defaultValue: 'Launch Jigsaw',
                })}
                className="flex-1 min-w-0"
                style={{
                  height: 'clamp(40px, 10cqmin, 72px)',
                  paddingLeft: 'clamp(10px, 3cqmin, 24px)',
                  paddingRight: 'clamp(10px, 3cqmin, 24px)',
                }}
                title={t('widgets.random.launchJigsawHint', {
                  defaultValue: 'Show expert groups',
                })}
                icon={
                  <Sparkles
                    style={{
                      width: 'clamp(16px, 4.5cqmin, 32px)',
                      height: 'clamp(16px, 4.5cqmin, 32px)',
                    }}
                  />
                }
              >
                <SectionLabel
                  as="span"
                  size="inherit"
                  weight="black"
                  tracking="wider"
                  tone="inherit"
                  block={false}
                  className="truncate"
                  style={{
                    fontSize:
                      'calc(clamp(11px, 3cqmin, 18px) * var(--widget-text-scale, 1))',
                  }}
                >
                  {t('widgets.random.launchJigsawShort', {
                    defaultValue: 'Expert',
                  })}
                </SectionLabel>
              </Button>
              <GroupSizeStepper
                tourField="home"
                value={displayNumHomeGroups}
                onChange={setNumHomeGroups}
                label={t('widgets.random.homeLabelShort', {
                  defaultValue: 'HOME',
                })}
                title={t('widgets.random.homeGroupCount', {
                  defaultValue: 'Number of Home Groups',
                })}
              />
              <Button
                variant={jigsawView === 'home' ? 'primary' : 'secondary'}
                shape="pill"
                size="md"
                {...tourFieldAttr('random.jigsaw-view', 'random', 'home')}
                onClick={() => setJigsawView('home')}
                disabled={jigsawView === 'home'}
                aria-pressed={jigsawView === 'home'}
                aria-label={t('widgets.random.launchHomeGroup', {
                  defaultValue: 'Launch Home Group',
                })}
                className="flex-1 min-w-0"
                style={{
                  height: 'clamp(40px, 10cqmin, 72px)',
                  paddingLeft: 'clamp(10px, 3cqmin, 24px)',
                  paddingRight: 'clamp(10px, 3cqmin, 24px)',
                }}
                title={t('widgets.random.launchHomeGroupHint', {
                  defaultValue: 'Return to home groups',
                })}
                icon={
                  <Home
                    style={{
                      width: 'clamp(16px, 4.5cqmin, 32px)',
                      height: 'clamp(16px, 4.5cqmin, 32px)',
                    }}
                  />
                }
              >
                <SectionLabel
                  as="span"
                  size="inherit"
                  weight="black"
                  tracking="wider"
                  tone="inherit"
                  block={false}
                  className="truncate"
                  style={{
                    fontSize:
                      'calc(clamp(11px, 3cqmin, 18px) * var(--widget-text-scale, 1))',
                  }}
                >
                  {t('widgets.random.launchHomeGroupShort', {
                    defaultValue: 'Home',
                  })}
                </SectionLabel>
              </Button>
              <Button
                variant="hero"
                size="md"
                shape="pill"
                {...tourAttr('random.pick', widget.id, widget.type)}
                onClick={handlePickByHand}
                disabled={isSpinning}
                className="shrink-0"
                style={{
                  width: 'clamp(40px, 10cqmin, 72px)',
                  height: 'clamp(40px, 10cqmin, 72px)',
                  padding: 0,
                }}
                aria-label={isSpinning ? 'Picking' : 'Randomize'}
                title={isSpinning ? 'Picking...' : 'Randomize'}
                icon={
                  <Shuffle
                    className={isSpinning ? 'animate-spin' : ''}
                    style={{
                      width: 'clamp(20px, 5cqmin, 36px)',
                      height: 'clamp(20px, 5cqmin, 36px)',
                    }}
                  />
                }
              />
            </div>
          ) : (
            <div
              className="w-full flex"
              style={{
                padding:
                  'clamp(min(6px, 3cqmin), 1.5cqmin, 14px) clamp(8px, 2cqmin, 16px)',
                gap: 'clamp(6px, 2cqmin, 14px)',
              }}
            >
              {mode === 'groups' &&
                Array.isArray(displayResult) &&
                displayResult.length > 0 &&
                ((typeof displayResult[0] === 'object' &&
                  displayResult[0] !== null &&
                  'names' in displayResult[0]) ||
                  Array.isArray(displayResult[0])) && (
                  <Button
                    variant="secondary"
                    shape="pill"
                    {...tourAttr(
                      'random.send-to-scoreboard',
                      widget.id,
                      widget.type
                    )}
                    onClick={handleSendToScoreboard}
                    aria-label={t('widgets.random.sendToScoreboard')}
                    style={{
                      width: 'clamp(40px, 10cqmin, 72px)',
                      height: 'clamp(40px, 10cqmin, 72px)',
                      padding: 0,
                    }}
                    className="shrink-0"
                    title={t('widgets.random.sendToScoreboard')}
                    icon={
                      <Trophy
                        style={{
                          width: 'clamp(20px, 5cqmin, 36px)',
                          height: 'clamp(20px, 5cqmin, 36px)',
                        }}
                        className="text-amber-500"
                      />
                    }
                  />
                )}
              {mode === 'groups' && (
                <GroupSizeStepper
                  tourField="size"
                  value={groupCountMode ? displayNumGroups : groupSize}
                  onChange={groupCountMode ? setNumGroups : setGroupSize}
                  label={
                    groupCountMode
                      ? t('widgets.random.groupsLabelShort', {
                          defaultValue: 'GROUPS',
                        })
                      : t('widgets.random.perGroupLabelShort', {
                          defaultValue: 'PER GROUP',
                        })
                  }
                  tourProps={tourAttr(
                    'random.group-size',
                    widget.id,
                    widget.type
                  )}
                  onLabelClick={toggleGroupingMode}
                  labelTitle={
                    groupCountMode
                      ? t('widgets.random.switchToGroupSize', {
                          defaultValue: 'Switch to students per group',
                        })
                      : t('widgets.random.switchToGroupCount', {
                          defaultValue: 'Switch to number of groups',
                        })
                  }
                  title={
                    groupCountMode
                      ? t('widgets.random.groupCount', {
                          defaultValue: 'Number of Groups',
                        })
                      : t('widgets.random.groupSize', {
                          defaultValue: 'Group Size',
                        })
                  }
                />
              )}
              {mode === 'jigsaw' && !hasJigsawGroups && (
                <>
                  <GroupSizeStepper
                    tourField="home"
                    value={displayNumHomeGroups}
                    onChange={setNumHomeGroups}
                    label={t('widgets.random.homeLabelShort', {
                      defaultValue: 'HOME',
                    })}
                    title={t('widgets.random.homeGroupCount', {
                      defaultValue: 'Number of Home Groups',
                    })}
                  />
                  <GroupSizeStepper
                    tourField="expert"
                    value={displayNumExpertGroups}
                    onChange={setNumExpertGroups}
                    label={t('widgets.random.expertLabelShort', {
                      defaultValue: 'EXPERT',
                    })}
                    title={t('widgets.random.expertGroupCount', {
                      defaultValue: 'Number of Expert Groups',
                    })}
                  />
                </>
              )}
              {/* Rotate: shifts each group's unlocked members one group
                  forward. Only relevant once groups exist and there are
                  at least two of them. */}
              {mode === 'groups' &&
                Array.isArray(displayResult) &&
                displayResult.length > 1 &&
                ((typeof displayResult[0] === 'object' &&
                  displayResult[0] !== null &&
                  'names' in displayResult[0]) ||
                  Array.isArray(displayResult[0])) && (
                  <Button
                    variant="secondary"
                    shape="pill"
                    {...tourAttr('random.rotate', widget.id, widget.type)}
                    onClick={handleRotate}
                    aria-label={t('widgets.random.rotateGroups', {
                      defaultValue: 'Rotate groups',
                    })}
                    style={{
                      width: 'clamp(40px, 10cqmin, 72px)',
                      height: 'clamp(40px, 10cqmin, 72px)',
                      padding: 0,
                    }}
                    className="shrink-0 ml-auto"
                    title={t('widgets.random.rotateGroupsHint', {
                      defaultValue:
                        'Rotate — shift each group forward by one (locked students stay put).',
                    })}
                    icon={
                      <RefreshCw
                        className={isRotating ? 'animate-spin' : ''}
                        style={{
                          width: 'clamp(20px, 5cqmin, 36px)',
                          height: 'clamp(20px, 5cqmin, 36px)',
                        }}
                      />
                    }
                  />
                )}
              <Button
                variant="hero"
                size="md"
                shape="pill"
                {...tourAttr('random.pick', widget.id, widget.type)}
                onClick={handlePickByHand}
                disabled={isSpinning}
                className={`flex-shrink-0${mode === 'groups' && Array.isArray(displayResult) && displayResult.length > 1 ? '' : ' ml-auto'}`}
                style={{
                  width: 'clamp(min(40px, 30cqmin), 10cqmin, 72px)',
                  height: 'clamp(min(40px, 30cqmin), 10cqmin, 72px)',
                  padding: 0,
                }}
                aria-label={isSpinning ? 'Picking' : 'Randomize'}
                title={isSpinning ? 'Picking...' : 'Randomize'}
                icon={
                  <Shuffle
                    className={isSpinning ? 'animate-spin' : ''}
                    style={{
                      width: 'clamp(min(20px, 15cqmin), 5cqmin, 36px)',
                      height: 'clamp(min(20px, 15cqmin), 5cqmin, 36px)',
                    }}
                  />
                }
              />
            </div>
          )
        }
      />
      {absentModal}
    </>
  );
};
