import type {
  ConnectionBlock,
  ConnectionStep,
  FollowConnection,
  SequenceConnection,
  WidgetConnection,
  WidgetData,
  WidgetType,
} from '@/types';
import { isValidConnection } from '@/utils/dashboardSanitize';
import {
  actionDefFor,
  connectionDefFor,
  followSlotOf,
  type ConnectionHandAction,
} from '@/config/widgetConnections';

type Config = Record<string, unknown>;
export type WidgetPatches = Record<string, Config>;

const byId = (widgets: WidgetData[]) => new Map(widgets.map((w) => [w.id, w]));

const newId = () => crypto.randomUUID();

export const liveSteps = (
  seq: SequenceConnection,
  widgets: WidgetData[]
): ConnectionStep[] => {
  const ids = new Set(widgets.map((w) => w.id));
  return seq.steps
    .map((s) => ({
      ...s,
      actions: s.actions.filter((a) => ids.has(a.widgetId)),
    }))
    .filter((s) => s.actions.length > 0 || (s.waitSeconds ?? 0) > 0);
};

export const connectionWidgetIds = (
  c: WidgetConnection,
  widgets: WidgetData[]
): string[] => {
  const ids = new Set(widgets.map((w) => w.id));
  const all =
    c.kind === 'follow'
      ? [c.leaderId, c.followerId]
      : c.steps.flatMap((s) => s.actions.map((a) => a.widgetId));
  return [...new Set(all)].filter((id) => ids.has(id));
};

export const isConnectionLive = (
  c: WidgetConnection,
  widgets: WidgetData[]
): boolean => connectionWidgetIds(c, widgets).length >= 2;

export const liveConnections = (
  connections: WidgetConnection[] | undefined,
  widgets: WidgetData[]
): WidgetConnection[] =>
  (connections ?? []).filter(
    (c) => isValidConnection(c) && isConnectionLive(c, widgets)
  );

export const warningScheduleOf = (
  seq: SequenceConnection,
  widgets: WidgetData[]
): WidgetData | undefined => {
  const first = liveSteps(seq, widgets)[0]?.actions[0];
  if (first?.action !== 'warn') return undefined;
  return widgets.find(
    (w) =>
      w.id === first.widgetId &&
      (w.type === 'schedule' || w.type === 'specialist-schedule')
  );
};

export interface StepApplyResult {
  patches: WidgetPatches;
  blocked: boolean;
  ends: boolean;
}

export const applyStep = (
  step: ConnectionStep,
  widgets: WidgetData[],
  now: number,
  block?: ConnectionBlock
): StepApplyResult => {
  const map = byId(widgets);
  const patches: WidgetPatches = {};
  let ends = false;
  for (const a of step.actions) {
    const w = map.get(a.widgetId);
    if (!w) continue;
    const def = actionDefFor(w.type, a.action);
    if (!def) continue;
    const config = { ...(w.config as Config), ...(patches[w.id] ?? {}) };
    const result = def.apply(config, now, a.params, block);
    if (!result) return { patches: {}, blocked: true, ends: false };
    patches[w.id] = { ...(patches[w.id] ?? {}), ...result.patch };
    if (result.ends) {
      ends = true;
      break;
    }
  }
  return { patches, blocked: false, ends };
};

const BLOCK_END_GRACE_MS = 5000;

export const runOutlivedBlock = (
  run: { block?: { endsAt: number } } | null | undefined,
  now: number
): boolean => !!run?.block && now >= run.block.endsAt + BLOCK_END_GRACE_MS;

export const isStepFinished = (
  step: ConnectionStep,
  widgets: WidgetData[],
  stepStartedAt: number,
  now: number
): boolean => {
  if ((step.waitSeconds ?? 0) > 0 && step.actions.length === 0) {
    return now >= stepStartedAt + (step.waitSeconds ?? 0) * 1000;
  }
  if (step.advance === 'now') return true;
  if (step.advance === 'next') return false;
  const map = byId(widgets);
  return step.actions.every((a) => {
    const w = map.get(a.widgetId);
    if (!w) return true;
    const def = actionDefFor(w.type, a.action);
    return (
      !def?.isFinished || def.isFinished(w.config as Config, now, stepStartedAt)
    );
  });
};

export const stepWaits = (
  step: ConnectionStep,
  widgets: WidgetData[]
): boolean => {
  if (step.actions.length === 0) return (step.waitSeconds ?? 0) > 0;
  if (step.advance === 'next') return true;
  if (step.advance === 'now') return false;
  const map = byId(widgets);
  return step.actions.some((a) => {
    const w = map.get(a.widgetId);
    return !!(w && actionDefFor(w.type, a.action)?.isFinished);
  });
};

export interface AdvanceResult {
  sequence: SequenceConnection;
  patches: WidgetPatches;
  finished: boolean;
}

export const nextStepIndex = (
  seq: SequenceConnection,
  steps: ConnectionStep[],
  widgets: WidgetData[]
): number | null => {
  const run = seq.run;
  if (!run || steps.length === 0) return null;
  const next = run.stepIndex + 1;
  if (next < steps.length) return next;
  if (seq.repeat === 'once' || run.block) return null;
  if (!steps.some((s) => stepWaits(s, widgets))) return null;
  if (
    seq.repeat === 'count' &&
    run.loops + 1 >= Math.max(1, seq.repeatCount ?? 1)
  ) {
    return null;
  }
  return 0;
};

export const advanceRun = (
  seq: SequenceConnection,
  widgets: WidgetData[],
  now: number,
  deviceId: string
): AdvanceResult => {
  const run = seq.run;
  const steps = liveSteps(seq, widgets);
  const stop = (patches: WidgetPatches = {}): AdvanceResult => ({
    sequence: { ...seq, run: null },
    patches,
    finished: true,
  });
  if (!run || steps.length === 0) return stop();
  const next = nextStepIndex(seq, steps, widgets);
  if (next === null) return stop();
  const loops = next <= run.stepIndex ? run.loops + 1 : run.loops;
  const applied = applyStep(steps[next], widgets, now, run.block);
  if (applied.blocked) return stop();
  if (applied.ends) return stop(applied.patches);
  return {
    sequence: {
      ...seq,
      run: {
        deviceId,
        stepIndex: next,
        stepStartedAt: now,
        loops,
        ...(run.block && { block: run.block }),
      },
    },
    patches: applied.patches,
    finished: false,
  };
};

export interface JoinResult {
  sequence: SequenceConnection;
  patches: WidgetPatches;
  finished?: boolean;
}

export const joinRunByHand = (
  seq: SequenceConnection,
  widgets: WidgetData[],
  widgetId: string,
  hand: ConnectionHandAction,
  now: number,
  deviceId: string
): JoinResult | null => {
  const widget = widgets.find((w) => w.id === widgetId);
  if (!widget) return null;
  const steps = liveSteps(seq, widgets);
  const matches = (s: ConnectionStep) =>
    s.actions.some(
      (a) =>
        a.widgetId === widgetId &&
        actionDefFor(widget.type, a.action)?.hand === hand
    );
  const current = seq.run?.stepIndex ?? -1;
  if (
    seq.run &&
    steps[current] &&
    matches(steps[current]) &&
    !isStepFinished(steps[current], widgets, seq.run.stepStartedAt, now)
  ) {
    return null;
  }
  const order = steps.map((_, i) => (current + 1 + i) % steps.length);
  const index = order.find((i) => matches(steps[i]));
  if (index === undefined) return null;
  const pressedAt = steps[index].actions.findIndex(
    (a) => a.widgetId === widgetId
  );
  const rest = {
    ...steps[index],
    actions: steps[index].actions.slice(pressedAt + 1),
  };
  const block = seq.run?.block;
  const applied = applyStep(rest, widgets, now, block);
  if (applied.ends) {
    return {
      sequence: { ...seq, run: null },
      patches: applied.patches,
      finished: true,
    };
  }
  return {
    sequence: {
      ...seq,
      run: {
        deviceId,
        stepIndex: index,
        stepStartedAt: now,
        loops: seq.run?.loops ?? 0,
        ...(block && { block }),
      },
    },
    patches: applied.blocked ? {} : applied.patches,
  };
};

export const startRun = (
  seq: SequenceConnection,
  widgets: WidgetData[],
  now: number,
  deviceId: string,
  block?: ConnectionBlock
): (JoinResult & { finished: boolean }) | null => {
  const steps = liveSteps(seq, widgets);
  if (steps.length === 0) return null;
  const applied = applyStep(steps[0], widgets, now, block);
  if (applied.blocked) return null;
  if (applied.ends) {
    return {
      sequence: { ...seq, run: null },
      patches: applied.patches,
      finished: true,
    };
  }
  return {
    finished: false,
    sequence: {
      ...seq,
      run: {
        deviceId,
        stepIndex: 0,
        stepStartedAt: now,
        loops: 0,
        ...(block && { block }),
      },
    },
    patches: applied.patches,
  };
};

export interface PickedWidget {
  id: string;
  type: WidgetType;
  config?: Record<string, unknown>;
}

export interface ConnectionDraft {
  sequence: SequenceConnection | null;
  follows: WidgetConnection[];
}

const isStep = (p: PickedWidget) => !!connectionDefFor(p.type)?.defaultAction;

const followPair = (
  a: PickedWidget,
  b: PickedWidget,
  pickCount: number
): { leaderId: string; followerId: string } | null => {
  if (pickCount > 2 && isStep(a) && isStep(b)) return null;
  if (connectionDefFor(b.type)?.follows?.includes(a.type)) {
    return { leaderId: a.id, followerId: b.id };
  }
  if (connectionDefFor(a.type)?.follows?.includes(b.type)) {
    return { leaderId: b.id, followerId: a.id };
  }
  return null;
};

const canRunOut = (steps: ConnectionStep[], picks: PickedWidget[]) => {
  const byId = new Map(picks.map((p) => [p.id, p]));
  return steps.some((s) =>
    s.actions.some((a) => {
      const p = byId.get(a.widgetId);
      return !!p && !!actionDefFor(p.type, a.action)?.runsOut?.(p.config ?? {});
    })
  );
};

export const draftFromPicks = (
  picks: PickedWidget[],
  { minSteps = 2 }: { minSteps?: number } = {}
): ConnectionDraft => {
  const closesLoop =
    picks.length > 2 && picks[picks.length - 1].id === picks[0].id;
  const ordered = closesLoop ? picks.slice(0, -1) : picks;
  const follows: WidgetConnection[] = [];
  const followerIds = new Set<string>();
  const slots = new Set<string>();
  for (let i = 1; i < picks.length; i++) {
    const [a, b] = [picks[i - 1], picks[i]];
    const pair = followPair(a, b, picks.length);
    if (!pair) continue;
    const [leader, follower] = pair.leaderId === a.id ? [a, b] : [b, a];
    const slot = `${follower.id}|${followSlotOf(follower.type, leader.type)}`;
    if (!slots.has(slot)) {
      slots.add(slot);
      followerIds.add(pair.followerId);
      follows.push({ id: newId(), kind: 'follow', ...pair });
    }
  }
  const pickTypes = new Map(picks.map((p) => [p.id, p.type]));
  const built: ConnectionStep[] = ordered
    .filter((p) => !followerIds.has(p.id))
    .flatMap((p) => {
      const def = connectionDefFor(p.type);
      if (!def?.defaultAction) return [];
      const params = def.actions
        .find((a) => a.id === def.defaultAction)
        ?.defaultParams?.(p.config ?? {});
      return [
        {
          id: newId(),
          actions: [
            {
              widgetId: p.id,
              action: def.defaultAction,
              ...(params && { params }),
            },
          ],
        },
      ];
    });
  const steps = built.map((s, i): ConnectionStep => {
    const a = s.actions[0];
    const afterWarning = i > 0 && built[i - 1].actions[0]?.action === 'warn';
    return afterWarning &&
      a?.action === 'restart' &&
      pickTypes.get(a.widgetId) === 'time-tool'
      ? { ...s, actions: [{ ...a, action: 'start-to-block-end' }] }
      : s;
  });
  const sequence: SequenceConnection | null =
    steps.length >= minSteps
      ? {
          id: newId(),
          kind: 'sequence',
          steps,
          repeat: closesLoop || canRunOut(steps, picks) ? 'until-done' : 'once',
        }
      : null;
  return { sequence, follows };
};

export const followLeaderId = (
  connections: WidgetConnection[] | undefined,
  widgets: WidgetData[],
  followerId: string,
  slot?: string
): string | undefined => {
  const map = slot === undefined ? undefined : byId(widgets);
  const followerType = map?.get(followerId)?.type;
  for (const c of liveConnections(connections, widgets)) {
    if (c.kind !== 'follow' || c.followerId !== followerId) continue;
    const leaderType = map?.get(c.leaderId)?.type;
    if (
      !map ||
      (followerType &&
        leaderType &&
        followSlotOf(followerType, leaderType) === slot)
    ) {
      return c.leaderId;
    }
  }
  return undefined;
};

export const sharesFollowSlot = (
  a: FollowConnection,
  b: FollowConnection,
  widgets: WidgetData[]
): boolean => {
  if (a.followerId !== b.followerId) return false;
  const map = byId(widgets);
  const follower = map.get(a.followerId);
  const leaderA = map.get(a.leaderId);
  const leaderB = map.get(b.leaderId);
  if (!follower || !leaderA || !leaderB) return true;
  return (
    followSlotOf(follower.type, leaderA.type) ===
    followSlotOf(follower.type, leaderB.type)
  );
};

export const followerIds = (
  connections: WidgetConnection[] | undefined,
  widgets: WidgetData[],
  leaderId: string
): string[] =>
  liveConnections(connections, widgets).flatMap((c) =>
    c.kind === 'follow' && c.leaderId === leaderId ? [c.followerId] : []
  );

export const followConnection = (
  leaderId: string,
  followerId: string
): FollowConnection => ({
  id: newId(),
  kind: 'follow',
  leaderId,
  followerId,
});

export const followingScoreboard = (
  connections: WidgetConnection[] | undefined,
  widgets: WidgetData[],
  reviewId: string
): { connection: WidgetConnection; scoreboard: WidgetData } | undefined => {
  const review = widgets.find((w) => w.id === reviewId);
  if (review?.type !== 'review') return undefined;
  for (const c of liveConnections(connections, widgets)) {
    if (c.kind !== 'follow' || c.leaderId !== reviewId) continue;
    const scoreboard = widgets.find(
      (w) => w.id === c.followerId && w.type === 'scoreboard'
    );
    if (
      scoreboard &&
      followLeaderId(connections, widgets, scoreboard.id, 'teams') === reviewId
    ) {
      return { connection: c, scoreboard };
    }
  }
  return undefined;
};
