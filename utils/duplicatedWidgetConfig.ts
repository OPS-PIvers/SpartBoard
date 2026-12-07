import type {
  Dashboard,
  NextUpConfig,
  WidgetConnection,
  WidgetData,
} from '@/types';

/** A copy gets its own Next Up queue, never the original's Drive file. */
export function duplicatedWidgetConfig(
  target: WidgetData
): WidgetData['config'] {
  const config = structuredClone(target.config);
  if (target.type !== 'nextUp') return config;
  const next = config as NextUpConfig;
  return {
    ...next,
    activeDriveFileId: null,
    sessionName: null,
    isActive: false,
    createdAt: 0,
    lastUpdated: 0,
  };
}

/** A copied board's Next Up widgets get new ids (so their own session) and a fresh queue; Connections follow the new ids. */
export function withOwnNextUpSessions<
  T extends Pick<Dashboard, 'widgets' | 'connections' | 'settings'>,
>(board: T): T {
  const ids = new Map<string, string>();
  const widgets = board.widgets.map((w) => {
    if (w.type !== 'nextUp') return w;
    const id = crypto.randomUUID();
    ids.set(w.id, id);
    return { ...w, id, config: duplicatedWidgetConfig(w) };
  });
  if (ids.size === 0) return board;
  const remap = (id: string) => ids.get(id) ?? id;
  const connections = board.connections?.map((c): WidgetConnection => {
    if (c.kind === 'follow') {
      return {
        ...c,
        leaderId: remap(c.leaderId),
        followerId: remap(c.followerId),
      };
    }
    return {
      ...c,
      steps: c.steps.map((s) => ({
        ...s,
        actions: s.actions.map((a) => ({ ...a, widgetId: remap(a.widgetId) })),
      })),
    };
  });
  const spotlight = board.settings?.spotlightWidgetId;
  const settings =
    spotlight && ids.has(spotlight)
      ? { ...board.settings, spotlightWidgetId: remap(spotlight) }
      : board.settings;
  return { ...board, widgets, connections, settings };
}
