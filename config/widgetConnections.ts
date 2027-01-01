import type {
  ChecklistConfig,
  ConnectionBlock,
  GlobalFeature,
  RandomConfig,
  ScheduleConfig,
  TimeToolConfig,
  WidgetType,
} from '@/types';
import {
  clockStateOf,
  secondsAt,
  startFreshClock,
  timeToolClockPatch,
} from '@/utils/timeToolClock';
import { currentShuffleName } from '@/utils/randomCurrentName';
import {
  CONNECTION_ROLES,
  type ConnectionRole,
} from '@/functions/src/shared/connectionRoles';
import { checkOffCurrent } from '@/utils/checklistCurrent';
import {
  computeEffectiveTimes,
  resolveActiveSchedule,
} from '@/components/widgets/Schedule/utils';

type Config = Record<string, unknown>;

export interface ConnectionActionResult {
  patch: Config;
  ends?: boolean;
}

export interface ConnectionActionDef {
  id: string;
  label: string;
  apply: (
    config: Config,
    now: number,
    params?: Record<string, unknown>,
    block?: ConnectionBlock
  ) => ConnectionActionResult | null;
  isFinished?: (config: Config, now: number, stepStartedAt: number) => boolean;
  defaultParams?: (config: Config) => Record<string, unknown>;
  hand?: ConnectionHandAction;
  waitsFor?: 'end' | 'next-block';
  runsOut?: (config: Config) => 'names' | 'items' | undefined;
}

export type ConnectionHandAction = 'start' | 'next';

export interface WidgetConnectionDef {
  actions: ConnectionActionDef[];
  defaultAction: string;
  follows?: readonly WidgetType[];
  followSlots?: Partial<Record<WidgetType, string>>;
}

const asTimer = (c: Config) => c as unknown as TimeToolConfig;

const timerFinished = (c: Config, now: number): boolean => {
  const t = asTimer(c);
  if (t.mode !== 'timer') return true;
  const phase = clockStateOf(t).phase;
  if (phase === 'expired') return true;
  return phase === 'running' && secondsAt(t, now) <= 0;
};

type ActionBehaviour = Omit<ConnectionActionDef, 'id' | 'label'>;

const timerAction = (
  event: 'restart' | 'start' | 'pause' | 'reset',
  waits: boolean
): ActionBehaviour => ({
  apply: (c, now) => {
    const t = asTimer(c);
    const patch =
      event === 'start' && clockStateOf(t).phase === 'expired'
        ? timeToolClockPatch(t, { type: 'restart', now })
        : event === 'reset'
          ? timeToolClockPatch(t, { type: 'reset' })
          : timeToolClockPatch(t, { type: event, now });
    return { patch: patch ?? {} };
  },
  ...(waits && { isFinished: timerFinished, waitsFor: 'end' as const }),
  ...(event === 'restart' || event === 'start' ? { hand: 'start' } : {}),
});

const randomNext: ActionBehaviour = {
  hand: 'next',
  runsOut: (c) => (c.mode === 'shuffle' ? 'names' : undefined),
  apply: (c, now) => {
    const r = c as unknown as RandomConfig;
    if (r.mode !== 'shuffle') return { patch: { externalTrigger: now } };
    const current = currentShuffleName(r);
    if (!current) return null;
    const doneNames = [...(r.doneNames ?? []), current];
    const after = { ...r, doneNames };
    return { patch: { doneNames }, ends: !currentShuffleName(after) };
  },
};

const setField = (patch: Config): ActionBehaviour => ({
  apply: () => ({ patch }),
});

const bump = (field: string, hand?: ConnectionHandAction): ActionBehaviour => ({
  ...(hand && { hand }),
  apply: (_c, now) => ({ patch: { [field]: now } }),
});

const checklistNext: ActionBehaviour = {
  hand: 'next',
  runsOut: () => 'items',
  apply: (c) => {
    const result = checkOffCurrent(c as unknown as ChecklistConfig);
    return result ? { patch: result.patch, ends: result.ends } : null;
  },
};

const secondsOfDay = (t: number) => {
  const d = new Date(t);
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
};

const nextBlockStarted = (c: Config, now: number, startedAt: number) => {
  if (new Date(now).toDateString() !== new Date(startedAt).toDateString()) {
    return true;
  }
  const sc = c as unknown as ScheduleConfig;
  const active = resolveActiveSchedule(
    sc.schedules ?? [],
    sc.items ?? [],
    new Date(now).getDay()
  );
  if (!active) return false;
  const from = secondsOfDay(startedAt);
  const d = new Date(now);
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const items = active.schedule.items.filter(
    (i) => !i.oneOffDate || i.oneOffDate === today
  );
  const starts = computeEffectiveTimes(items)
    .filter((t) => !t.isIdle && t.startSec > from)
    .map((t) => t.startSec);
  if (starts.length === 0) return false;
  return secondsOfDay(now) >= Math.min(...starts);
};

const blockWarn: ActionBehaviour = {
  apply: (_c, now, _params, block) =>
    block
      ? {
          patch: {
            warningAlert: {
              id: `${block.endsAt}:${block.task}`,
              at: now,
              task: block.task,
              minutes: Math.max(1, Math.ceil((block.endsAt - now) / 60000)),
              sound: block.sound,
            },
          },
        }
      : { patch: {} },
};

type ConnectableType = keyof typeof CONNECTION_ROLES;

type Behaviours = {
  [T in ConnectableType]: Record<
    keyof (typeof CONNECTION_ROLES)[T]['actions'],
    ActionBehaviour
  >;
};

const BEHAVIOURS: Behaviours = {
  'time-tool': {
    restart: timerAction('restart', true),
    start: timerAction('start', true),
    pause: timerAction('pause', false),
    reset: timerAction('reset', false),
    'start-to-block-end': {
      apply: (_c, now, _params, block) => {
        if (!block) return null;
        const seconds = Math.max(1, Math.round((block.endsAt - now) / 1000));
        return { patch: { ...startFreshClock(seconds, now) } };
      },
      waitsFor: 'end',
      isFinished: timerFinished,
    },
  },
  random: { next: randomNext },
  music: {},
  traffic: {
    red: setField({ active: 'red' }),
    yellow: setField({ active: 'yellow' }),
    green: setField({ active: 'green' }),
    off: setField({ active: 'none' }),
  },
  expectations: {
    'voice-0': setField({ voiceLevel: 0 }),
    'voice-1': setField({ voiceLevel: 1 }),
    'voice-2': setField({ voiceLevel: 2 }),
    'voice-3': setField({ voiceLevel: 3 }),
    'voice-4': setField({ voiceLevel: 4 }),
  },
  nextUp: { next: bump('externalTrigger', 'next') },
  stations: { rotate: bump('rotationTrigger', 'next') },
  sound: {},
  qr: {},
  recessGear: {},
  'need-do-put-then': {},
  checklist: { next: checklistNext },
  schedule: {
    'next-block': {
      apply: () => ({ patch: {} }),
      isFinished: nextBlockStarted,
      waitsFor: 'next-block',
    },
    warn: blockWarn,
  },
  'specialist-schedule': { warn: blockWarn },
  'work-symbols': {
    show: {
      apply: (_c, _now, params) =>
        typeof params?.symbolId === 'string'
          ? { patch: { selectedSymbolId: params.symbolId } }
          : { patch: {} },
      defaultParams: (c) => ({ symbolId: c.selectedSymbolId ?? null }),
    },
  },
  materials: {
    show: {
      apply: (c, _now, params) => {
        const offered = new Set(
          Array.isArray(c.selectedItems) ? (c.selectedItems as unknown[]) : []
        );
        const items = Array.isArray(params?.items) ? params.items : [];
        return {
          patch: { activeItems: items.filter((id) => offered.has(id)) },
        };
      },
      defaultParams: (c) => ({
        items: Array.isArray(c.activeItems) ? c.activeItems : [],
      }),
    },
  },
  scoreboard: {},
  text: {},
  'activity-wall': {},
  miniApp: {},
  review: {},
  weather: {},
};

const withRole = (
  role: ConnectionRole,
  behaviours: Record<string, ActionBehaviour>
): WidgetConnectionDef => ({
  ...role,
  actions: Object.entries(role.actions).map(([id, label]) => ({
    id,
    label,
    ...behaviours[id],
  })),
});

export const WIDGET_CONNECTIONS: Partial<
  Record<WidgetType, WidgetConnectionDef>
> = Object.fromEntries(
  (Object.keys(CONNECTION_ROLES) as ConnectableType[]).map((type) => [
    type,
    withRole(CONNECTION_ROLES[type], BEHAVIOURS[type]),
  ])
);

export const connectionDefFor = (
  type: WidgetType
): WidgetConnectionDef | undefined => WIDGET_CONNECTIONS[type];

export const followSlotOf = (
  followerType: WidgetType,
  leaderType: WidgetType
): string => WIDGET_CONNECTIONS[followerType]?.followSlots?.[leaderType] ?? '';

export const isConnectable = (type: WidgetType): boolean =>
  !!WIDGET_CONNECTIONS[type];

const CONNECTION_FEATURE: Partial<Record<WidgetType, GlobalFeature>> = {
  'need-do-put-then': 'need-do-put-then-redesign',
};

export const isConnectableFor = (
  type: WidgetType,
  canAccessFeature: (id: GlobalFeature) => boolean
): boolean => {
  const feature = CONNECTION_FEATURE[type];
  return isConnectable(type) && (!feature || canAccessFeature(feature));
};

export const actionDefFor = (
  type: WidgetType,
  actionId: string
): ConnectionActionDef | undefined =>
  WIDGET_CONNECTIONS[type]?.actions.find((a) => a.id === actionId);
