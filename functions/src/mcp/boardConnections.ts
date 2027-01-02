import { randomUUID } from 'node:crypto';
import { connectionRoleOf } from '../shared/connectionRoles';
import { isRecord } from '../utils/guards';

type Doc = Record<string, unknown>;

export const MAX_CONNECTION_STEPS = 12;
const MAX_CONNECTIONS = 20;
const SET_UP_IN_SPARTBOARD = new Set(['warn', 'start-to-block-end', 'show']);
const NOT_OFFERED = new Set(['need-do-put-then']);

export class ConnectionProblem extends Error {}

export interface StepInput {
  widget_id: string;
  action?: string;
  at_the_same_time?: { widget_id: string; action?: string }[];
  then?: 'when_finished' | 'right_away' | 'next_button';
  wait_seconds?: number;
}

export type ConnectionOp =
  | {
      op: 'connect_steps';
      steps: StepInput[];
      repeat?: 'once' | 'until_done';
      repeat_count?: number;
    }
  | { op: 'follow'; leader_widget_id: string; follower_widget_id: string }
  | { op: 'remove_connection'; connection_id: string };

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export const connectionsOf = (board: Doc): Doc[] =>
  Array.isArray(board.connections)
    ? board.connections.filter(isRecord).filter((c) => !!str(c.id))
    : [];

const recordsIn = (value: unknown): Doc[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const widgetsIn = (connection: Doc): string[] =>
  connection.kind === 'follow'
    ? [str(connection.leaderId), str(connection.followerId)]
    : recordsIn(connection.steps)
        .flatMap((step) => recordsIn(step.actions))
        .map((action) => str(action.widgetId));

const working = (
  connections: readonly Doc[],
  widgets: readonly Doc[]
): Doc[] => {
  const here = new Set(widgets.map((w) => str(w.id)));
  return connections.filter(
    (c) => new Set(widgetsIn(c).filter((id) => here.has(id))).size >= 2
  );
};

export const withoutRuns = (connections: readonly Doc[]): Doc[] =>
  connections.map((c) => {
    const out = { ...c };
    delete out.run;
    return out;
  });

export const withOwnRuns = (
  shared: readonly Doc[],
  own: readonly Doc[]
): Doc[] => {
  const runs = new Map(
    own.flatMap((c) => ('run' in c ? [[str(c.id), c.run] as const] : []))
  );
  return withoutRuns(shared).map((c) =>
    runs.has(str(c.id)) ? { ...c, run: runs.get(str(c.id)) } : c
  );
};

const sameSteps = (a: Doc, b: Doc): boolean =>
  JSON.stringify([a.steps, a.repeat, a.repeatCount]) ===
  JSON.stringify([b.steps, b.repeat, b.repeatCount]);

export const withCurrentRuns = (
  saved: readonly Doc[],
  current: readonly Doc[]
): Doc[] =>
  withOwnRuns(
    saved,
    current.filter((c) => saved.some((s) => s.id === c.id && sameSteps(s, c)))
  );

export const offeredActions = (type: string): Record<string, string> =>
  NOT_OFFERED.has(type)
    ? {}
    : Object.fromEntries(
        Object.entries(connectionRoleOf(type)?.actions ?? {}).filter(
          ([id]) => !SET_UP_IN_SPARTBOARD.has(id)
        )
      );

export const offeredFollows = (type: string): string[] =>
  NOT_OFFERED.has(type) ? [] : [...(connectionRoleOf(type)?.follows ?? [])];

const actionFor = (widget: Doc, wanted: string | undefined): Doc => {
  const type = str(widget.type);
  const actions = offeredActions(type);
  const names = Object.keys(actions);
  if (names.length === 0)
    throw new ConnectionProblem(
      `a ${type} widget has no step Claude can add; see connections in get_board_guide`
    );
  const preferred = connectionRoleOf(type)?.defaultAction ?? '';
  const action = wanted ?? (preferred in actions ? preferred : names[0]);
  if (!Object.hasOwn(actions, action))
    throw new ConnectionProblem(
      `"${action.slice(0, 40)}" is not an action of a ${type} widget; use ${names.join(', ')}`
    );
  return { widgetId: str(widget.id), action };
};

const stepsOf = (step: StepInput, find: (id: string) => Doc): Doc[] => {
  const together = [step, ...(step.at_the_same_time ?? [])];
  const ids = together.map((s) => s.widget_id);
  if (new Set(ids).size < ids.length)
    throw new ConnectionProblem('a step uses each widget once');
  const main: Doc = {
    id: randomUUID(),
    actions: together.map((s) => actionFor(find(s.widget_id), s.action)),
  };
  if (step.then === 'right_away') main.advance = 'now';
  if (step.then === 'next_button') main.advance = 'next';
  if (step.wait_seconds)
    return [
      main,
      { id: randomUUID(), actions: [], waitSeconds: step.wait_seconds },
    ];
  return [main];
};

const sequenceOf = (
  op: Extract<ConnectionOp, { op: 'connect_steps' }>,
  find: (id: string) => Doc
): Doc => {
  const steps = op.steps.flatMap((step) => stepsOf(step, find));
  const used = new Set(
    op.steps.flatMap((s) => [
      s.widget_id,
      ...(s.at_the_same_time ?? []).map((a) => a.widget_id),
    ])
  );
  if (used.size < 2)
    throw new ConnectionProblem('a connection needs at least two widgets');
  return {
    id: randomUUID(),
    kind: 'sequence',
    steps,
    ...(op.repeat_count
      ? { repeat: 'count', repeatCount: op.repeat_count }
      : { repeat: op.repeat === 'until_done' ? 'until-done' : 'once' }),
  };
};

const slotOf = (follower: string, leader: string): string =>
  connectionRoleOf(follower)?.followSlots?.[leader as never] ?? '';

const withFollow = (
  connections: readonly Doc[],
  leader: Doc,
  follower: Doc,
  typeOf: (id: string) => string
): Doc[] => {
  const [lead, follow] = [str(leader.type), str(follower.type)];
  const allowed = offeredFollows(follow);
  if (!allowed.includes(lead))
    throw new ConnectionProblem(
      allowed.length > 0
        ? `a ${follow} widget can follow ${allowed.join(' or ')}, not ${lead}`
        : `a ${follow} widget can't follow another widget`
    );
  const kept = connections.filter(
    (c) =>
      c.kind !== 'follow' ||
      c.followerId !== follower.id ||
      slotOf(follow, typeOf(str(c.leaderId))) !== slotOf(follow, lead)
  );
  return [
    ...kept,
    {
      id: randomUUID(),
      kind: 'follow',
      leaderId: str(leader.id),
      followerId: str(follower.id),
    },
  ];
};

export const applyConnectionOp = (
  connections: readonly Doc[],
  op: ConnectionOp,
  widgets: readonly Doc[]
): { connections: Doc[]; change: string } => {
  const byId = new Map(widgets.map((w) => [str(w.id), w]));
  const find = (id: string): Doc => {
    const widget = byId.get(id);
    if (!widget)
      throw new ConnectionProblem(
        `widget ${id.slice(0, 128)} is not on this board; read get_board for widget ids`
      );
    return widget;
  };
  if (op.op === 'remove_connection') {
    const left = connections.filter((c) => c.id !== op.connection_id);
    if (left.length === connections.length)
      throw new ConnectionProblem(
        'that connection is not on this board; read get_board for connection ids'
      );
    return { connections: left, change: 'Removed a connection.' };
  }
  const next =
    op.op === 'follow'
      ? withFollow(
          connections,
          find(op.leader_widget_id),
          find(op.follower_widget_id),
          (id) => str(byId.get(id)?.type)
        )
      : [...connections, sequenceOf(op, find)];
  if (working(next, widgets).length > MAX_CONNECTIONS)
    throw new ConnectionProblem(
      `a board holds ${MAX_CONNECTIONS} connections at most`
    );
  return { connections: next, change: 'Connected widgets.' };
};

const stepOut = (step: Doc): Doc => {
  const actions = Array.isArray(step.actions)
    ? step.actions.filter(isRecord)
    : [];
  return {
    ...(actions.length > 0
      ? {
          actions: actions.map((a) => ({
            widget_id: str(a.widgetId),
            action: str(a.action),
          })),
        }
      : {}),
    ...(typeof step.waitSeconds === 'number'
      ? { wait_seconds: step.waitSeconds }
      : {}),
    ...(step.advance === 'now' ? { then: 'right_away' } : {}),
    ...(step.advance === 'next' ? { then: 'next_button' } : {}),
  };
};

const repeatOut = (connection: Doc): Doc =>
  connection.repeat === 'count'
    ? { repeat_count: connection.repeatCount }
    : { repeat: connection.repeat === 'until-done' ? 'until_done' : 'once' };

export const connectionsOut = (board: Doc): { connections?: Doc[] } => {
  const widgets = recordsIn(board.widgets);
  const all = working(connectionsOf(board), widgets).slice(0, MAX_CONNECTIONS);
  if (all.length === 0) return {};
  return {
    connections: all.map((c) =>
      c.kind === 'follow'
        ? {
            connection_id: c.id,
            leader_widget_id: str(c.leaderId),
            follower_widget_id: str(c.followerId),
          }
        : {
            connection_id: c.id,
            ...repeatOut(c),
            steps: (Array.isArray(c.steps) ? c.steps : [])
              .filter(isRecord)
              .map(stepOut),
          }
    ),
  };
};
