import React, {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  useLayoutEffect,
} from 'react';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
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

import { SCOREBOARD_COLORS as TEAM_COLORS } from '@/config/scoreboard';
import { RandomWheel } from './RandomWheel';
import { RandomSlots } from './RandomSlots';
import { RandomFlash, RANDOM_FLASH_PLACEHOLDER } from './RandomFlash';

// Cached length of the placeholder text so the result-text font formula can
// size around the exact string RandomFlash renders when no winner is set.
const PLACEHOLDER_LENGTH = RANDOM_FLASH_PLACEHOLDER.length;
import { RandomGroups } from './RandomGroups';
import { buildNameFormatter, type NameParts } from './displayNames';
import {
  defaultGroupLook,
  defaultRandomGroupName,
  isPlainGroupName,
} from './groupNames';
import { useAuth } from '@/context/useAuth';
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
import { markPreviewUsed } from '@/utils/previewUsage';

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

// What a class or pool change wipes, so one class's draw never shows under another.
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
  const rosterGroupsEnabled = useRosterGroupsGate();
  const { canAccessFeature } = useAuth();
  const groupLooksOn = canAccessFeature('group-maker-looks');
  const config = widget.config as RandomConfig;
  const looksShown = groupLooksOn && config.mode === 'groups';
  useEffect(() => {
    if (looksShown) markPreviewUsed('group-maker-looks');
  }, [looksShown]);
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
  // Read in the deferred pick callback; a migrated widget's auto-start became a Sequence.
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
  // Classic jigsaw is "4 home groups of 4 → 4 expert groups of 4", so default
  // to 4 in jigsaw mode when the user hasn't explicitly set a size. Other
  // modes keep the historical default of 3. An explicit user choice always
  // wins (slider writes config.groupSize, which short-circuits the fallback).
  const groupSize = configGroupSize ?? (mode === 'jigsaw' ? 4 : 3);
  // Groups mode can be driven by members-per-group or by a target group count.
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

  // Monotonic generation counter for in-flight picks. Bumped whenever the
  // user resets, cycles modes, or the active roster changes mid-spin so the
  // deferred jigsaw/groups setTimeout can detect that its result is stale
  // and bail before clobbering the new state.
  const spinGenRef = useRef(0);

  // Ref kept in sync with the latest `soundEnabled` prop value on every render.
  // setInterval/setTimeout callbacks in handlePick are created inside a click
  // handler (not a useEffect), so they capture a stale closure. Reading from
  // this ref instead of the closure-captured `soundEnabled` ensures the callback
  // always sees the current value even if the teacher toggles sound mid-spin.
  const soundEnabledRef = useRef(soundEnabled);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  soundEnabledRef.current = soundEnabled;

  // Ref kept in sync with the latest `activeDashboard` value on every render.
  // performUpdate (defined inside handlePick) closes over `activeDashboard` at
  // click time. For flash/slots mode the deferred setInterval fires ~1.7 s
  // later; if the dashboard mutated in the interim (Firestore update, widget
  // added/removed) the stale snapshot would cause autoStartTimer to target the
  // wrong time-tool widget. Reading from this ref instead guarantees we always
  // act on the current dashboard state when performUpdate fires.
  const activeDashboardRef = useRef(activeDashboard);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  activeDashboardRef.current = activeDashboard;

  // Sync displayResult when config.lastResult changes (e.g. mode switch clears
  // it) using the "adjusting state while rendering" pattern. Doing this in a
  // useEffect would leave displayResult stale for one render, which crashed
  // RandomFlash when the old value was RandomGroup[] and the new mode is
  // 'single'.
  const [prevLastResult, setPrevLastResult] = useState(config.lastResult);
  if (config.lastResult !== prevLastResult) {
    setPrevLastResult(config.lastResult);
    setDisplayResult(normalizeLastResult(config.lastResult));
  }

  // Local jigsaw groups state: render falls back to this when config hasn't
  // round-tripped yet (the gap between setIsSpinning(false) and the Firestore
  // listener replay) or when updateWidget is a no-op (e.g. view-only board).
  // Without it the UI stays empty after a Pick on view-only boards because
  // the jigsaw render reads exclusively from config.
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

  // Adjust localJigsaw when the config-side jigsaw groups change (mode swap,
  // roster swap, manual reset). Reference equality is sufficient because
  // updateWidget rewrites the array on every change.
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
  // The saved choice, not the resolved one: a class this user can't see (a collaborator, a copied board) must not wipe the draw.
  const savedRosterId = config.rosterId ?? widgetRosterId;

  // Track active roster to only clear when it actually changes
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

  // Clear session data when active roster changes to avoid cross-contamination.
  // Narrowing the pool counts as a change: a half-drawn pick-one round or a
  // stale group grid would still hold students the pool no longer includes.
  useEffect(() => {
    // Pinning an older widget to the class it already shows is not a class change.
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
      // Only write when there is actually transient state to clear —
      // otherwise every roster swap costs a Firestore round-trip.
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
    // Pool first, then absences — a 5-student group with 1 absent picks from
    // 4. A group deleted out from under the widget falls back to whole class.
    const pool =
      rosterGroupsEnabled && rosterPoolGroupId
        ? activeRoster.groups?.find((g) => g.id === rosterPoolGroupId)
        : undefined;
    const inPool = pool ? new Set(pool.studentIds) : null;
    return activeRoster.students.filter(
      (s) => !absentIds.has(s.id) && (!inPool || inPool.has(s.id))
    );
  }, [activeRoster, rosterMode, rosterPoolGroupId, rosterGroupsEnabled]);

  // Saved groups the teacher wants kept together, resolved to ids present in
  // the pool. Empty cohorts (all absent, or a deleted group) drop out here.
  const lockedCohorts = useMemo<string[][]>(() => {
    // Gated here too, not only in the settings UI: a board saved while the
    // feature was on must stop constraining draws the moment it is switched off.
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

  const nameFormat = groupLooksOn
    ? (config.nameFormat ?? 'first-last')
    : 'first-last';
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

  // Keep a ref to the latest `students` array so the flash/slots setInterval
  // callbacks always read the current value even if props/config change
  // mid-animation (stale-closure guard — same pattern as DiceWidget's
  // diceCountRef/configRef fix in PR #1749). `soundEnabledRef` is declared
  // above and already mirrors `soundEnabled` for the same reason.
  const studentsRef = useRef(students);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in timers/handlers
  studentsRef.current = students;

  // Inline stepper display: mirror the call-site default so the on-widget
  // controls show what Pick will actually use until the user sets explicit
  // values. groupSize already has its own default applied above.
  const estimatedHomeGroupCount = Math.max(
    1,
    Math.ceil(students.length / safeSize(groupSize))
  );
  // Jigsaw HOME stepper drives a target home-group COUNT (parallel to the
  // EXPERT stepper). Fall back to the count implied by `groupSize` for
  // widgets created before `numHomeGroups` existed. Clamp to >= 2 so the
  // stepper/slider min (also 2) and the displayed value can never disagree
  // on tiny inputs (1 student, or groupSize > students).
  const displayNumHomeGroups = Math.max(
    2,
    configNumHomeGroups ?? estimatedHomeGroupCount
  );
  // EXPERT default is "2 home groups per expert group". Base it on the
  // home-group count the widget will actually use at pick time
  // (`displayNumHomeGroups`), not on the legacy `estimatedHomeGroupCount`
  // — otherwise an explicit `numHomeGroups` change wouldn't shift the
  // EXPERT default in sync.
  const displayNumExpertGroups =
    configNumExpertGroups ?? Math.max(2, Math.ceil(displayNumHomeGroups / 2));

  // Groups mode, count variant: fall back to the count the size control would
  // have produced so flipping the label doesn't jump to an unrelated number.
  const displayNumGroups = Math.max(
    2,
    configNumGroups ?? estimatedHomeGroupCount
  );

  const setGroupSize = (next: number) => {
    // updateWidget merges partial config into existing state — don't spread
    // ...config here, since it's a closure-captured snapshot that may be stale.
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
  // Seed the incoming control from the outgoing one so the group cards on
  // screen stay put when the teacher switches what the stepper means.
  const toggleGroupingMode = () => {
    updateWidget(widget.id, {
      config: groupCountMode
        ? {
            groupingMode: 'size',
            // Floor of 2 matches the stepper's min so the control can never
            // display a value it refuses to step back to.
            groupSize: Math.max(
              2,
              Math.ceil(students.length / Math.max(1, displayNumGroups))
            ),
          }
        : {
            groupingMode: 'count',
            // Seed from what size mode is showing right now, not from a
            // numGroups left behind by an earlier count-mode session.
            numGroups: Math.max(2, estimatedHomeGroupCount),
          },
    });
  };

  // ───────── Manual editing state (locks, unassigned, placeholders) ─────────
  //
  // When mode is groups/jigsaw and no result exists yet, we still want to
  // show empty group cards so teachers can manually drag students into them.
  // Placeholders are kept in component state with stable UUIDs so chip
  // dragIds and droppable zone ids don't churn across renders. They only
  // regenerate when the desired count (group size / number of home groups /
  // student count) changes.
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

  // Picking a class here sets this widget's class only, never the board's.
  const handleSelectClass = (rosterId: string, groupId: string | null) => {
    // A view-only board can't save widget config, so switch the viewer's own class instead.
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

  // Render-side jigsaw groups: prefer config (the source of truth that
  // survives reload) but fall back to localJigsaw so the UI never goes blank
  // between a Pick and the Firestore round-trip — and so view-only boards
  // (where updateWidget is a no-op) still show the picked groups locally.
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

  // ───────── Editable groups + unassigned tray plumbing ─────────
  //
  // currentGroups is whatever the user is currently looking at and may edit:
  //  • mode 'groups' with a result   → displayResult as RandomGroup[]
  //  • mode 'groups' empty           → placeholder groups (committed on first edit)
  //  • mode 'jigsaw' home view       → renderedHomeGroups, or placeholders
  //  • mode 'jigsaw' expert view     → renderedExpertGroups (no placeholder
  //                                    — expert groups are derived, so the
  //                                    "fresh" empty state happens only on
  //                                    the home tab)
  //  • mode 'shuffle' / 'single'     → null (handled elsewhere)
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

  // Commit a fresh groups array back to config under the right field for
  // the current mode/view. Mirrors the original handlePick `performUpdate`
  // shape but doesn't trigger any of the sound/effect/sharedGroups logic.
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
          // Editing home groups invalidates the previously-derived expert
          // groups — teachers expect to re-launch jigsaw after a manual
          // home edit. Clear expert so the next Randomize regenerates it.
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
      // Checking off the Current name by hand moves a Connection Run to its "next name" step.
      if (marking && name === currentShuffleName(config)) {
        reportHandAction(widget.id, 'next');
      }
    },
    [config, doneNames, updateWidget, widget.id]
  );

  // Transient flag that pulses on each rotate click so the rotate icon can
  // briefly spin (visual feedback that something happened — the rest of
  // the widget changes in place and doesn't otherwise hint at the action).
  const [isRotating, setIsRotating] = useState(false);
  const rotateAnimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // In-flight pick timers, cleared on unmount so a closed widget stops ticking.
  const spinTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  // Saves an in-flight pick's result on unmount, since maximize and spotlight remount the widget.
  const pendingFinishRef = useRef<(() => void) | null>(null);

  // Rotate students one group forward (Group N's unlocked members go to
  // Group N+1; wraps around). Group IDs / names / colors stay put, so
  // sharedGroups customization survives. Mirrors the Stations widget's
  // clockwise rotate semantic — useful for jigsaw / station-style rotations
  // without needing a fresh randomize.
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
    // Wrap in a View Transition so chips visibly slide from their old
    // group cards to their new ones (when the browser supports it).
    // Without locks rotation keeps the same pairs, so only locked rotations add a round.
    const recent =
      lockedNames.length > 0
        ? { before: groupsFromDisplay, add: true }
        : undefined;
    withViewTransition(() => commitGroups(rotated, undefined, recent));
    // Brief icon spin — matches the Randomize button's spin idiom so the
    // controls feel consistent under touch.
    if (rotateAnimTimer.current) clearTimeout(rotateAnimTimer.current);
    setIsRotating(true);
    rotateAnimTimer.current = setTimeout(() => setIsRotating(false), 500);
  }, [mode, groupsFromDisplay, lockedNames, commitGroups, addToast, t]);

  // Clean up the rotate-animation timer on unmount so it doesn't fire into
  // a dead component.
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
          // Clearing the override: drop the color field so SharedGroup
          // doesn't leak undefined into Firestore.
          const { color: _drop, ...rest } = g;
          return rest;
        });
      } else if (color) {
        // First-touch: invent an entry so we have somewhere to store the
        // color. Name falls back to the synthetic default in RandomGroups.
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
      // Resolve the target zone id (group id or shuffle row). Drops outside
      // a valid target are no-ops — removal happens through the AbsentButton
      // (roster level), not via the widget.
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

      // Shuffle: list + per-row drop targets.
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

      // Groups / jigsaw
      if (!currentGroups) return;
      const nextGroups = moveNameToGroup(currentGroups, name, targetZoneId);
      commitGroups(nextGroups, undefined, { before: currentGroups });
    },
    [mode, currentGroups, displayResult, commitGroups, updateWidget, widget.id]
  );

  const handleSendToScoreboard = () => {
    // 1. Normalize current groups from displayResult
    const rawResult = displayResult;
    let groups: RandomGroup[] | null = null;

    if (Array.isArray(rawResult) && rawResult.length > 0) {
      const first = rawResult[0];
      // Case A: Already in RandomGroup[] shape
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

    // With Connections on, the Scoreboard it fills or creates follows this Randomizer.
    const boardWidgets = activeDashboard?.widgets ?? [];
    if (connectionsOn && boardWidgets.some((w) => w.id === widget.id)) {
      connectScoreboard(groups);
      return;
    }

    // 2. Map to ScoreboardTeam — inherit name AND color from sharedGroups
    // when available so a custom-colored group header in the Randomizer
    // shows up as the matching color on the Scoreboard. Falls back to the
    // sequential palette only for groups the teacher hasn't customized.
    const newTeams: ScoreboardTeam[] = groups.map((group, index) => {
      const look = groupLooksOn ? defaultGroupLook(index) : null;
      let name = look?.name ?? `Group ${index + 1}`;
      let color: string =
        look?.color ?? TEAM_COLORS[index % TEAM_COLORS.length];
      if (group.id && activeDashboard?.sharedGroups) {
        const shared = activeDashboard.sharedGroups.find(
          (g) => g.id === group.id
        );
        if (shared) {
          if (
            shared.name?.trim() &&
            !(look && isPlainGroupName(shared.name, index))
          ) {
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

    // 3. Find or Create Scoreboard Widget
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
      // Create new widget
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
    // Never take over a Scoreboard whose teams already follow another widget.
    const target =
      linked ??
      scoreboards.find(
        (w) => !followLeaderId(connections, widgets, w.id, 'teams')
      );
    const teams = teamsFromGroups(
      groups,
      activeDashboard?.sharedGroups,
      // A Scoreboard already following keeps its scores; a newly connected one starts fresh.
      (linked?.config as ScoreboardConfig | undefined)?.teams ?? [],
      (count) =>
        groupLooksOn
          ? defaultGroupLook(count - 1).name
          : t('widgetSettings.scoreboard.groupName', { count }),
      groupLooksOn ? (i) => defaultGroupLook(i).color : undefined
    );
    const scoreboardId = target?.id ?? crypto.randomUUID();
    if (target) {
      // A fresh fill starts a fresh score history, so Undo never replays old changes onto the new teams.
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

  // Collect this widget's prior-pick RandomGroup IDs so we can drop them
  // from dashboard.sharedGroups before adding the new ones — otherwise the
  // collection grows unboundedly across re-picks. Downstream consumers
  // (e.g. ScoreboardTeam.linkedGroupId) keep their own name field, so
  // dropping the link gracefully degrades to "name only" rather than
  // erroring.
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
    // Sync guard: state is stale across the audio-resume await below.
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

    // CRITICAL: Resume AudioContext within the click handler to unlock sound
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
        // Firestore doesn't support nested arrays (e.g., string[][]).
        // If we have groups, we transform them into an array of objects.
        let syncResult = result;

        if (mode === 'groups' && Array.isArray(result) && result.length > 0) {
          // Check if it's string[][] (legacy)
          if (Array.isArray(result[0])) {
            syncResult = (result as string[][]).map((names) => ({
              names,
              id: crypto.randomUUID(),
            }));
          }
          // If it is already RandomGroup[] (has .names), we keep it
        }

        // If we have RandomGroups with IDs, sync them to Dashboard sharedGroups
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
            name: defaultRandomGroupName(i, groupLooksOn),
          }));

          const existing = (activeDashboardRef.current?.sharedGroups ?? []).map(
            (sg) => {
              // An untouched "Group N" from before group looks takes its animal name.
              const i = groups.findIndex((g) => g.id === sg.id);
              return groupLooksOn && i >= 0 && isPlainGroupName(sg.name, i)
                ? { ...sg, name: defaultRandomGroupName(i, true) }
                : sg;
            }
          );
          const renamed = existing.some(
            (sg, i) => sg !== activeDashboardRef.current?.sharedGroups?.[i]
          );
          // IDs that are being reused on this randomize carry the user's
          // rename + color — never drop those, only prune the truly dead
          // ones (e.g. group count went from 6 → 4 and the last 2 ids
          // disappear).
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

        // Optimized update: only send what changed.
        // DashboardContext now handles deep merging of config.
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

        // Nexus: Auto-Start Timer Logic
        // Read from activeDashboardRef so we always act on the current
        // dashboard state, not the stale snapshot captured at click time.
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
            // Only start if not already running to avoid resetting start time unexpectedly
            if (!timeConfig.isRunning) {
              // Reset like NextUp so an expired timer doesn't re-fire its end-of-timer pick at once.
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
        // A fresh round never opens with the name that closed the last one.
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

      if (visualStyle === 'flash') {
        let count = 0;
        const stop = repeat(() => {
          // Read from refs so we always have the current students list and
          // soundEnabled flag — config/props can change between the time
          // setInterval fires and when it was created (stale-closure fix).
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

        const duration = 4000;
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
          // Read from refs so we always have the current students list and
          // soundEnabled flag — config/props can change between the time
          // setInterval fires and when it was created (stale-closure fix).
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
        // Bail if the user reset / cycled mode / changed class while the
        // 500 ms timeout was pending — otherwise we'd write home/expert
        // groups for a mode the user already moved away from.
        if (myGen !== spinGenRef.current) {
          endSpin();
          return;
        }
        const lockedSet = new Set(lockedNames);
        // Locked students keep their existing group/position; everyone else
        // gets reshuffled. Roster-level absence is the only "sit-out" path.
        const includeName = (name: string) => !lockedSet.has(name);
        const existingHome = renderedHomeGroups;
        const useLockPath =
          lockedSet.size > 0 &&
          Array.isArray(existingHome) &&
          existingHome.length > 0;

        // Reuse the existing home-group IDs in order so sharedGroups custom
        // names/colors survive re-randomize. Expert groups regenerate from
        // scratch (their composition is derived) so they get fresh IDs and
        // are intentionally NOT preserved here.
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
          // A locked group stays intact as a HOME group only. Expert groups
          // disperse it by round-robin below, because dispersal is the whole
          // point of the activity (D14).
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

        // With < 2 home groups, "expert groups" degenerate into 1-person
        // singletons (each has nobody to compare notes with). With the
        // count-based HOME control, this only happens when the class itself
        // has fewer than 2 students — adjusting Number of Home Groups can't
        // help, so the message points at the only remedy.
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
          // User requested more home groups than the class can fill —
          // makeNameGroupsByCount / makeRestrictedGroupsByCount clamp to
          // students.length to avoid empty groups, so surface the discrepancy.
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
          // The user explicitly set numExpertGroups too high for this class
          // size — the algorithm filtered empty buckets / merged singletons
          // and produced fewer groups than requested. Surface this so the
          // stepper value doesn't silently disagree with the visible result.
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
        // Wrap home-group state updates in a View Transition so chips
        // visibly move from old groups to new ones on re-randomize.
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
          // Preserve user renames/colors on ids that survive — only drop
          // entries for ids that vanished entirely on this regenerate.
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
            // Clear any legacy "sit out" entries from older builds — those
            // are now expressed via roster absence, not widget state.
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
        // Locked students keep their existing slot/group; everyone else
        // gets reshuffled. Roster-level absence is the only "sit-out" path.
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
            // Lock-aware: keep locked names at their current indices,
            // shuffle the rest.
            result = shuffleWithLocks(existing, lockedNames);
          } else {
            result = shuffleArray(students);
          }
        } else {
          const existingGroups = groupsFromDisplay;
          // With "avoid recent partners" on, each maker runs many times and keeps the least-repeated result.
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

          // Reuse the existing group IDs in order, so any sharedGroups
          // entries (custom name + color) stay attached to the same "slot"
          // across re-randomize. The lock-aware path already preserves IDs
          // via mergeLockedWithFresh; this helper handles the no-lock paths.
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
              // Ids are deliberately not preserved here: the output order is
              // reshuffled (D11), so carrying slot colors across would pin the
              // locked cohort to a recognisable colour instead.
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
          // The count makers clamp to the student count rather than emit empty
          // groups, so say so when the class can't fill the requested number.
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
        // Wrap the state updates in a View Transition so chips slide from
        // their old positions to new ones (groups + shuffle modes) instead
        // of snapping. Falls back to a plain update on browsers without
        // View Transition support.
        withViewTransition(() => {
          setDisplayResult(result);
          endSpin();
          // Always clear legacy unassignedNames after a successful pick.
          performUpdate(result, undefined, [], groupsExtra);
        });
      }, 500);
    }
  };

  // A teacher's own pick counts as a Connection "next name"; shuffle's button reshuffles instead.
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
        // Every device with the board open sees the trigger; only the one that claims it picks.
        void claimTrigger(config.externalTrigger).then((won) => {
          if (won) void handlePickRef.current();
        });
      }
    }
  }, [config.externalTrigger, isSpinning, claimTrigger]);

  // Use the longest individual word (not full name length) so that a single
  // word is never forced to wrap. cqw (container-width-relative) units ensure
  // the chosen font size fits within the widget's actual width regardless of
  // the widget's aspect ratio.
  const maxWordLength = useMemo(
    () =>
      shownStudents
        .flatMap((name) => name.trim().split(/[ \t\n\r\f\v]+/))
        .reduce((maxLen, word) => Math.max(maxLen, word.length), 0),
    [shownStudents]
  );

  // Size the result text to fit the CURRENTLY DISPLAYED string so short
  // winners ("1.") fill the widget instead of being pinned to whatever the
  // longest student name in the roster happens to be.
  //
  // Horizontal fit: 75/N cqw guarantees an N-char single word fits inside
  // the widget. The numerator comes from Lexend bold uppercase running
  // ~1.13× font-size per char (wider than typical sans-serif because of
  // letters like R/E/A/D/W) with a ~15 % safety margin —
  // i.e. 100 % / (1.13 × 1.15) ≈ 75 cqw per character. Multi-word strings
  // wrap at ASCII whitespace (white-space normal, no mid-word breaks)
  // so the formula only needs to fit the longest single word.
  //
  // Caps: cqw clamps to [4, 80]. The 80 ceiling lets 1-2 char results
  // ("1.", "X") grow into available vertical space without being clipped
  // by an artificially tight horizontal cap. cqh cap of 60 gives single-
  // word results room to fill ~60 % of widget height while still leaving
  // two lines' worth of room for a typical FirstName-LastName pick that
  // wraps (60×2 = 120 cqh; vertical clipping only kicks in on widgets
  // shorter than ~83 % of the line-height-doubled font, which is rare for
  // teacher-sized widgets).
  //
  // NBSP-joined names ("Mary[NBSP]Smith"): we split on ASCII whitespace
  // only, NOT \s, because CSS `white-space: normal` does not wrap at NBSP
  // — splitting on it would size the font for a single word but the
  // browser would render the NBSP-joined string as one unbreakable unit
  // and overflow horizontally.
  //
  // Falls back to `PLACEHOLDER_LENGTH` ("Ready?") when displayResult is
  // empty / not a string (e.g. Groups mode), so the formula stays defined
  // independently of roster contents (a 1-letter "Q" roster must not
  // shrink the placeholder font formula).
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
    // Truly-empty case: no roster AND no displayed result. The placeholder
    // can grow generously into the empty widget — use a wider cqw and a
    // tighter cqh cap so the lone "Ready?" reads from across the room.
    if (maxWordLength === 0 && displayedWordLength === 0 && !isSpinning) {
      return 'min(26cqw, 20cqh)';
    }
    // Three regimes — keep them in sync with the tests in
    // tests/components/widgets/RandomWidget.test.tsx "text scaling" block:
    //   - Spinning: use the roster's worst-case word so the font is stable
    //     across animation ticks (otherwise every random name swap retriggers
    //     a font-size transition mid-spin).
    //   - Settled winner: size to the actually-displayed string so short
    //     winners ("1.") fill the widget.
    //   - Placeholder (no displayResult): use PLACEHOLDER_LENGTH so the
    //     placeholder text RandomFlash renders ("Ready?") fits regardless
    //     of what roster (or empty roster) is loaded.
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
      <button
        {...tourAttr('random.show-absent', widget.id, widget.type)}
        onClick={() => setAbsentModalOpen(true)}
        className="flex items-center bg-brand-blue-primary text-white rounded-full font-bold hover:bg-brand-blue-dark transition-colors"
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
      </button>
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
                  <span
                    className="font-black uppercase text-brand-blue-primary truncate min-w-0 tracking-widest"
                    style={{
                      fontSize:
                        'calc(clamp(min(13px, 10cqmin), 3.5cqmin, 18px) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {currentModeLabel}
                  </span>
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
                    <span
                      className="font-black uppercase text-slate-500 tabular-nums tracking-wide shrink-0"
                      style={{
                        fontSize:
                          'calc(clamp(11px, 2.8cqmin, 14px) * var(--widget-text-scale, 1))',
                      }}
                    >
                      {remainingStudents.length} Left
                    </span>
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
                      groupLooks={groupLooksOn}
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
                <span
                  className="font-black uppercase tracking-wider truncate"
                  style={{
                    fontSize:
                      'calc(clamp(11px, 3cqmin, 18px) * var(--widget-text-scale, 1))',
                  }}
                >
                  {t('widgets.random.launchJigsawShort', {
                    defaultValue: 'Expert',
                  })}
                </span>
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
                <span
                  className="font-black uppercase tracking-wider truncate"
                  style={{
                    fontSize:
                      'calc(clamp(11px, 3cqmin, 18px) * var(--widget-text-scale, 1))',
                  }}
                >
                  {t('widgets.random.launchHomeGroupShort', {
                    defaultValue: 'Home',
                  })}
                </span>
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
