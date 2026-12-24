import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type {
  ChecklistConfig,
  ConnectionStep,
  Dashboard,
  FeaturePermission,
  ScheduleConfig,
  SequenceConnection,
  SpecialistScheduleConfig,
  SpecialistScheduleGlobalConfig,
  WidgetConnection,
  WidgetData,
} from '@/types';
import {
  findDueWarning,
  markWarningFired,
  type DueWarning,
} from '@/components/widgets/Schedule/blockWarning';
import { findDueSpecialistWarning } from '@/components/widgets/SpecialistSchedule/blockWarning';
import { resolveBuildingConfig } from '@/components/widgets/SpecialistSchedule/utils';
import { resolveWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import { useRosterGroupsIntegrationSettingsState } from '@/hooks/useRosterGroupsIntegrationSettings';
import { checklistUsesClassRoster } from '@/utils/checklistCurrent';
import { engineView } from '@/utils/connectionRosterView';
import {
  advanceRun,
  isStepFinished,
  runOutlivedBlock,
  startRun,
  joinRunByHand,
  liveSteps,
  nextStepIndex,
  warningScheduleOf,
  type WidgetPatches,
} from '@/utils/connectionEngine';
import {
  CONNECTION_DEVICE_ID,
  onHandAction,
  onRunCommand,
  type RunCommand,
} from '@/utils/connectionSignals';
import { convertLegacyConnections } from '@/utils/legacyConnections';
import { claimBoardTrigger } from '@/utils/boardTriggerClaim';

type ApplyChanges = DashboardContextValue['applyConnectionChanges'];

const TICK_MS = 250;
const TAKEOVER_MS = 5000;
const STALE_RUN_MS = 10 * 60 * 1000;
const WARN_JITTER_MS = 1500;
const HIDDEN_JOIN_DELAY_MS = 3000;
const OTHER_PAGE_JOIN_DELAY_MS = 4000;
const CONVERT_RETRY_MS = 10000;

const sameConnections = (a: WidgetConnection[], b: WidgetConnection[]) => {
  const strip = (cs: WidgetConnection[]) =>
    JSON.stringify(
      cs.map((c) => (c.kind === 'sequence' ? { ...c, run: null } : c))
    );
  return strip(a) === strip(b);
};

const touches = (step: ConnectionStep | undefined, waiting: Set<string>) =>
  !!step && step.actions.some((a) => waiting.has(a.widgetId));

const pressWaits = (
  seq: SequenceConnection,
  widgets: WidgetData[],
  widgetId: string,
  waiting: Set<string>
) =>
  waiting.size > 0 &&
  liveSteps(seq, widgets).some(
    (s) => s.actions.some((a) => a.widgetId === widgetId) && touches(s, waiting)
  );

type TimerClock = { isRunning?: boolean; startTime?: number | null };

const runningTimers = (board: Dashboard, ids: string[]) =>
  ids.filter((id) =>
    board.widgets.some(
      (w) => w.id === id && !!(w.config as TimerClock).isRunning
    )
  );

const claimTimerStart = (board: Dashboard, timerId: string) => {
  const widget = board.widgets.find((w) => w.id === timerId);
  const startTime = (widget?.config as TimerClock | undefined)?.startTime;
  return typeof startTime === 'number'
    ? claimBoardTrigger(board.id, timerId, startTime)
    : Promise.resolve(true);
};

const claimTimerStarts = async (board: Dashboard, timerIds: string[]) => {
  const won = await Promise.all(
    timerIds.map((id) => claimTimerStart(board, id))
  );
  return timerIds.filter((_, i) => won[i]);
};

const hasRun = (d: Dashboard) =>
  (d.connections ?? []).some((c) => c.kind === 'sequence' && !!c.run);

const recentlyHandled = new Map<string, number>();
const HANDLED_MS = 1500;
const markHandled = (ids: string[]) => {
  const now = Date.now();
  ids.forEach((id) => recentlyHandled.set(id, now));
};

const write = (
  apply: ApplyChanges | undefined,
  board: Dashboard,
  patches: WidgetPatches,
  updated: Map<string, WidgetConnection>
) => {
  markHandled(Object.keys(patches));
  const connections = (board.connections ?? []).map(
    (c) => updated.get(c.id) ?? c
  );
  apply?.(board.id, patches, connections);
};

const dueWarningFor = (
  w: WidgetData,
  now: number,
  permissions: FeaturePermission[],
  selectedBuildings: string[]
): DueWarning | null => {
  if (w.type !== 'specialist-schedule') {
    return findDueWarning(w.config as unknown as ScheduleConfig, now);
  }
  const global = permissions.find((p) => p.widgetType === w.type)?.config as
    SpecialistScheduleGlobalConfig | undefined;
  const building = resolveBuildingConfig(
    global,
    resolveWidgetBuildingId(w, selectedBuildings)
  );
  return findDueSpecialistWarning(
    w.config as unknown as SpecialistScheduleConfig,
    building,
    now
  );
};

const RosterGroupsGateReader: React.FC<{
  onChange: (gate: { enabled: boolean; ready: boolean }) => void;
}> = ({ onChange }) => {
  const { canAccessFeature } = useAuth();
  const rollout = useRosterGroupsIntegrationSettingsState();
  const enabled = rollout.settings.enabled && canAccessFeature('roster-groups');
  const ready = rollout.loaded;
  useLayoutEffect(() => {
    onChange({ enabled, ready });
  }, [enabled, ready, onChange]);
  return null;
};

const needsRosterGroups = (boards: Dashboard[]) =>
  boards.some(
    (b) =>
      (b.connections ?? []).length > 0 &&
      b.widgets.some(
        (w) =>
          w.type === 'checklist' &&
          checklistUsesClassRoster(w.config as ChecklistConfig) &&
          !!(w.config as ChecklistConfig).rosterPoolGroupId
      )
  );

export const ConnectionsRunner: React.FC = () => {
  const { t } = useTranslation();
  const {
    dashboards,
    activeDashboard,
    applyConnectionChanges,
    addToast,
    rosters,
  } = useDashboard();
  const { featurePermissions, selectedBuildings } = useAuth();
  const [gate, setGate] = useState({ enabled: false, ready: false });
  const groupsEnabled = gate.enabled;
  const groupsReady = gate.ready;

  const latest = useRef({
    dashboards,
    activeDashboard,
    applyConnectionChanges,
    addToast,
    t,
    roster: { rosters, groupsEnabled, groupsReady },
    featurePermissions,
    selectedBuildings,
  });
  useLayoutEffect(() => {
    latest.current = {
      dashboards,
      activeDashboard,
      applyConnectionChanges,
      addToast,
      t,
      roster: { rosters, groupsEnabled, groupsReady },
      featurePermissions,
      selectedBuildings,
    };
  });

  useEffect(() => {
    return onHandAction((widgetId, hand) => {
      markHandled([widgetId]);
      const active = latest.current.activeDashboard;
      const board = active?.widgets.some((w) => w.id === widgetId)
        ? active
        : latest.current.dashboards.find((d) =>
            d.widgets.some((w) => w.id === widgetId)
          );
      if (!board) return;
      const { widgets, waiting } = engineView(board, latest.current.roster);
      const now = Date.now();
      const patches: WidgetPatches = {};
      const updated = new Map<string, WidgetConnection>();
      let finished = false;
      let held = false;
      for (const c of board.connections ?? []) {
        if (c.kind !== 'sequence') continue;
        if (pressWaits(c, widgets, widgetId, waiting)) {
          held = true;
          continue;
        }
        const joined = joinRunByHand(
          c,
          widgets,
          widgetId,
          hand,
          now,
          CONNECTION_DEVICE_ID
        );
        if (!joined) continue;
        updated.set(c.id, joined.sequence);
        Object.assign(patches, joined.patches);
        if (joined.finished) finished = true;
      }
      if (updated.size > 0) {
        write(latest.current.applyConnectionChanges, board, patches, updated);
        const startedTimer = board.widgets.some(
          (w) => w.id === widgetId && w.type === 'time-tool'
        );
        if (hand === 'start' && startedTimer) {
          void claimBoardTrigger(board.id, widgetId, now);
        }
      }
      if (finished) {
        latest.current.addToast(
          latest.current.t('connections.runFinished'),
          'info'
        );
      }
      if (held) {
        latest.current.addToast(
          latest.current.t('connections.classNotLoaded'),
          'info'
        );
      }
    });
  }, []);

  const wasRunning = useRef(new Map<string, boolean>());
  const joinWaits = useRef(new Set<number>());
  const unmounted = useRef(false);
  useEffect(() => {
    const waits = joinWaits.current;
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      waits.forEach((id) => window.clearTimeout(id));
      waits.clear();
    };
  }, []);
  useEffect(() => {
    const board = activeDashboard;
    if (!board) return;
    const started: string[] = [];
    const now = Date.now();
    for (const w of board.widgets) {
      if (w.type !== 'time-tool') continue;
      const key = `${board.id}:${w.id}`;
      const running = !!(w.config as { isRunning?: boolean }).isRunning;
      const before = wasRunning.current.get(key);
      wasRunning.current.set(key, running);
      const handled = now - (recentlyHandled.get(w.id) ?? 0) < HANDLED_MS;
      if (before === false && running && !handled) started.push(w.id);
    }
    if (started.length === 0 || !board.connections?.length) return;
    if (board.linkedShareRole === 'viewer' && !board.linkedShareEnded) return;
    const runDevices = board.connections.flatMap((c) =>
      c.kind === 'sequence' && c.run ? [c.run.deviceId] : []
    );
    const carriesRun = runDevices.includes(CONNECTION_DEVICE_ID);
    const delay = carriesRun
      ? 0
      : (runDevices.length > 0 ? OTHER_PAGE_JOIN_DELAY_MS : 0) +
        (document.visibilityState === 'hidden' ? HIDDEN_JOIN_DELAY_MS : 0);
    const planJoin = (timerIds: string[]) => {
      const current = latest.current.activeDashboard;
      if (current?.id !== board.id || !current.connections?.length) {
        return null;
      }
      const stillRunning = runningTimers(current, timerIds);
      if (stillRunning.length === 0) return null;
      const { widgets, waiting } = engineView(current, latest.current.roster);
      const at = Date.now();
      const patches: WidgetPatches = {};
      const updated = new Map<string, WidgetConnection>();
      const joiningTimers = new Set<string>();
      for (const c of current.connections) {
        if (c.kind !== 'sequence') continue;
        let seq: SequenceConnection = c;
        for (const id of stillRunning) {
          if (pressWaits(seq, widgets, id, waiting)) continue;
          const joined = joinRunByHand(
            seq,
            widgets,
            id,
            'start',
            at,
            CONNECTION_DEVICE_ID
          );
          if (!joined) continue;
          seq = joined.sequence;
          updated.set(c.id, seq);
          Object.assign(patches, joined.patches);
          joiningTimers.add(id);
        }
      }
      if (updated.size === 0) return null;
      return { board: current, patches, updated, timerIds: [...joiningTimers] };
    };
    type JoinPlan = NonNullable<ReturnType<typeof planJoin>>;
    const writeJoin = (plan: JoinPlan) =>
      write(
        latest.current.applyConnectionChanges,
        plan.board,
        plan.patches,
        plan.updated
      );
    const wait = window.setTimeout(() => {
      joinWaits.current.delete(wait);
      const plan = planJoin(started);
      if (!plan) return;
      if (carriesRun) {
        writeJoin(plan);
        plan.timerIds.forEach((id) => void claimTimerStart(plan.board, id));
        return;
      }
      void claimTimerStarts(plan.board, plan.timerIds).then((won) => {
        if (won.length === 0 || unmounted.current) return;
        const claimed = planJoin(won);
        if (claimed) writeJoin(claimed);
      });
    }, delay);
    joinWaits.current.add(wait);
  }, [activeDashboard]);

  useEffect(() => {
    let retry: number | undefined;
    const handle = (
      boardId: string,
      connectionId: string,
      command: RunCommand,
      tries: number,
      savedConnections?: WidgetConnection[]
    ) => {
      const board = latest.current.dashboards.find((d) => d.id === boardId);
      const seq = board?.connections?.find(
        (c): c is SequenceConnection =>
          c.id === connectionId && c.kind === 'sequence'
      );
      const stale =
        !!savedConnections &&
        !!board &&
        !sameConnections(board.connections ?? [], savedConnections);
      if ((!board || !seq || stale) && tries < 20) {
        retry = window.setTimeout(
          () =>
            handle(boardId, connectionId, command, tries + 1, savedConnections),
          100
        );
        return;
      }
      if (!board || !seq) return;
      if (command === 'stop') {
        write(
          latest.current.applyConnectionChanges,
          board,
          {},
          new Map([[seq.id, { ...seq, run: null }]])
        );
        return;
      }
      const { widgets, waiting } = engineView(board, latest.current.roster);
      const steps = liveSteps(seq, widgets);
      const nextIndex =
        command === 'next' ? nextStepIndex(seq, steps, widgets) : 0;
      if (nextIndex !== null && touches(steps[nextIndex], waiting)) {
        latest.current.addToast(
          latest.current.t('connections.classNotLoaded'),
          'info'
        );
        return;
      }
      if (command === 'next') {
        if (!seq.run) return;
        const moved = advanceRun(
          seq,
          widgets,
          Date.now(),
          CONNECTION_DEVICE_ID
        );
        write(
          latest.current.applyConnectionChanges,
          board,
          moved.patches,
          new Map([[seq.id, moved.sequence]])
        );
        if (moved.finished) {
          latest.current.addToast(
            latest.current.t('connections.runFinished'),
            'info'
          );
        }
        return;
      }
      const started = startRun(seq, widgets, Date.now(), CONNECTION_DEVICE_ID);
      if (!started) {
        latest.current.addToast(
          latest.current.t('connections.nothingToStart'),
          'info'
        );
        return;
      }
      write(
        latest.current.applyConnectionChanges,
        board,
        started.patches,
        new Map([[seq.id, started.sequence]])
      );
      if (started.finished) {
        latest.current.addToast(
          latest.current.t('connections.runFinished'),
          'info'
        );
      }
    };
    const off = onRunCommand((boardId, id, command, savedConnections) =>
      handle(boardId, id, command, 0, savedConnections)
    );
    return () => {
      off();
      window.clearTimeout(retry);
    };
  }, []);

  const converting = useRef(new Map<string, number>());
  useEffect(() => {
    const now = Date.now();
    for (const board of dashboards) {
      if (board.linkedShareRole === 'viewer' && !board.linkedShareEnded) {
        continue;
      }
      const result = convertLegacyConnections(board);
      if (!result) continue;
      const key = `${board.id}:${Object.keys(result.markers).sort().join(',')}`;
      const triedAt = converting.current.get(key);
      if (triedAt !== undefined && now - triedAt < CONVERT_RETRY_MS) continue;
      converting.current.set(key, now);
      applyConnectionChanges?.(board.id, result.markers, [
        ...(board.connections ?? []),
        ...result.connections,
      ]);
    }
  }, [dashboards, applyConnectionChanges]);

  const anyRun = dashboards.some(hasRun);
  const overdueSince = useRef(new Map<string, number>());
  const advancedAt = useRef(new Map<string, number>());
  const seenSteps = useRef(new Set<string>());
  const warnEligibleAt = useRef(new Map<string, number>());
  const staleSteps = useRef(new Set<string>());
  const heldToasts = useRef(new Set<string>());

  useEffect(() => {
    if (!anyRun) return;
    const tick = () => {
      const now = Date.now();
      for (const board of latest.current.dashboards) {
        if (!hasRun(board)) continue;
        if (board.linkedShareRole === 'viewer' && !board.linkedShareEnded) {
          continue;
        }
        const patches: WidgetPatches = {};
        const updated = new Map<string, WidgetConnection>();
        let finishedAny = false;
        const { widgets, waiting } = engineView(board, latest.current.roster);
        for (const c of board.connections ?? []) {
          if (c.kind !== 'sequence' || !c.run) continue;
          const key = `${board.id}:${c.id}`;
          if (now - (advancedAt.current.get(key) ?? 0) < TICK_MS * 2) continue;
          const seq: SequenceConnection = c;
          const run = c.run;
          if (runOutlivedBlock(run, now)) {
            advancedAt.current.set(key, now);
            updated.set(c.id, { ...seq, run: null });
            continue;
          }
          const stepKey = `${key}:${run.stepIndex}:${run.stepStartedAt}`;
          const firstLook = !seenSteps.current.has(stepKey);
          const steps = liveSteps(seq, board.widgets);
          const step = steps[run.stepIndex];
          const held = () => {
            if (heldToasts.current.has(stepKey)) return;
            heldToasts.current.add(stepKey);
            latest.current.addToast(
              latest.current.t('connections.classNotLoaded'),
              'info'
            );
          };
          if (touches(step, waiting)) {
            held();
            continue;
          }
          const done =
            !step || isStepFinished(step, widgets, run.stepStartedAt, now);
          if (!done) {
            seenSteps.current.add(stepKey);
            overdueSince.current.delete(key);
            continue;
          }
          const next = nextStepIndex(seq, steps, widgets);
          if (next !== null && touches(steps[next], waiting)) {
            held();
            continue;
          }
          seenSteps.current.add(stepKey);
          if (
            firstLook &&
            run.deviceId !== CONNECTION_DEVICE_ID &&
            now - run.stepStartedAt > STALE_RUN_MS
          ) {
            staleSteps.current.add(stepKey);
          }
          if (run.deviceId !== CONNECTION_DEVICE_ID) {
            const since = overdueSince.current.get(key) ?? now;
            overdueSince.current.set(key, since);
            if (now - since < TAKEOVER_MS) continue;
          }
          overdueSince.current.delete(key);
          advancedAt.current.set(key, now);
          if (staleSteps.current.has(stepKey)) {
            updated.set(c.id, { ...seq, run: null });
            continue;
          }
          const r = advanceRun(seq, widgets, now, CONNECTION_DEVICE_ID);
          updated.set(c.id, r.sequence);
          Object.assign(patches, r.patches);
          if (r.finished && !run.block) finishedAny = true;
        }
        if (updated.size === 0) continue;
        write(latest.current.applyConnectionChanges, board, patches, updated);
        if (finishedAny) {
          latest.current.addToast(
            latest.current.t('connections.runFinished'),
            'info'
          );
        }
      }
    };
    const id = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(id);
  }, [anyRun]);

  const watchWarnings = !!activeDashboard?.connections?.some(
    (c) =>
      c.kind === 'sequence' && !!warningScheduleOf(c, activeDashboard.widgets)
  );

  useEffect(() => {
    if (!watchWarnings) return;
    const tick = () => {
      const board = latest.current.activeDashboard;
      if (!board) return;
      if (board.linkedShareRole === 'viewer' && !board.linkedShareEnded) return;
      const { widgets, waiting } = engineView(board, latest.current.roster);
      const now = Date.now();
      const patches: WidgetPatches = {};
      const updated = new Map<string, WidgetConnection>();
      const due = new Map<string, DueWarning | null>();
      const fired = new Set<string>();
      for (const c of board.connections ?? []) {
        if (c.kind !== 'sequence' || c.run) continue;
        const schedule = warningScheduleOf(c, widgets);
        if (!schedule) continue;
        if (touches(liveSteps(c, widgets)[0], waiting)) continue;
        if (!due.has(schedule.id)) {
          due.set(
            schedule.id,
            dueWarningFor(
              schedule,
              now,
              latest.current.featurePermissions,
              latest.current.selectedBuildings
            )
          );
        }
        const warning = due.get(schedule.id);
        if (!warning) continue;
        const waitKey = `${board.id}:${c.id}:${warning.key}:${new Date(now).toDateString()}`;
        const eligibleAt = warnEligibleAt.current.get(waitKey);
        if (eligibleAt === undefined) {
          warnEligibleAt.current.set(
            waitKey,
            now + Math.random() * WARN_JITTER_MS
          );
          continue;
        }
        if (now < eligibleAt) continue;
        const started = startRun(
          c,
          widgets,
          now,
          CONNECTION_DEVICE_ID,
          warning.block
        );
        warnEligibleAt.current.set(waitKey, Infinity);
        if (!started) continue;
        updated.set(c.id, started.sequence);
        for (const [id, p] of Object.entries(started.patches)) {
          patches[id] = { ...(patches[id] ?? {}), ...p };
        }
        fired.add(schedule.id);
      }
      if (updated.size === 0) return;
      for (const id of fired) {
        const schedule = widgets.find((w) => w.id === id);
        const warning = due.get(id);
        if (!schedule || !warning) continue;
        patches[id] = {
          ...(patches[id] ?? {}),
          warningsFired: markWarningFired(
            schedule.config as unknown as ScheduleConfig,
            warning.key,
            now
          ),
        };
      }
      write(latest.current.applyConnectionChanges, board, patches, updated);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [watchWarnings]);

  return needsRosterGroups(dashboards) ? (
    <RosterGroupsGateReader onChange={setGate} />
  ) : null;
};
