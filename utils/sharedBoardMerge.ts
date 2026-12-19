import type {
  Dashboard,
  DrawableObject,
  WidgetConnection,
  WidgetData,
} from '@/types';
import { mergeWidget } from '@/utils/dashboardSaveMerge';
import { mergeAnnotationObjects } from '@/utils/annotationMerge';
import { stableStringify } from '@/utils/stableStringify';
import { scrubWidgetsPII } from '@/utils/dashboardPII';

export interface SharedBoardBaseline {
  widgets: WidgetData[];
  background: Dashboard['background'] | undefined;
  settings: Dashboard['settings'];
  globalStyle: Dashboard['globalStyle'];
  annotationObjects: DrawableObject[];
  connections: WidgetConnection[];
}

export const sharedConnections = (
  d: Pick<Dashboard, 'connections'>
): WidgetConnection[] =>
  (d.connections ?? []).map((c) => {
    if (c.kind !== 'sequence' || !('run' in c)) return c;
    const { run: _run, ...rest } = c;
    return rest;
  });

export const sharedBoardBaseline = (d: Dashboard): SharedBoardBaseline => ({
  widgets: d.widgets,
  background: d.background,
  settings: d.settings,
  globalStyle: d.globalStyle,
  annotationObjects: d.annotationOverlay?.objects ?? [],
  connections: sharedConnections(d),
});

export function mergeSharedConnections(
  local: Pick<Dashboard, 'connections'>,
  server: Pick<Dashboard, 'connections'>,
  base: Pick<SharedBoardBaseline, 'connections'> | undefined,
  keepLocalWithoutBase = false
): WidgetConnection[] {
  const localDefs = sharedConnections(local);
  const serverDefs = sharedConnections(server);
  const merged: WidgetConnection[] = [];
  if (!base) {
    merged.push(...serverDefs);
    if (keepLocalWithoutBase) {
      const serverIds = new Set(serverDefs.map((c) => c.id));
      merged.push(...localDefs.filter((c) => !serverIds.has(c.id)));
    }
  } else {
    const localById = new Map(localDefs.map((c) => [c.id, c]));
    const baseById = new Map(base.connections.map((c) => [c.id, c]));
    const serverIds = new Set(serverDefs.map((c) => c.id));
    for (const sc of serverDefs) {
      const lc = localById.get(sc.id);
      const bc = baseById.get(sc.id);
      if (!lc) {
        if (!bc) merged.push(sc);
        continue;
      }
      const changedHere = !bc || stableStringify(lc) !== stableStringify(bc);
      merged.push(changedHere ? lc : sc);
    }
    for (const lc of localDefs) {
      if (serverIds.has(lc.id)) continue;
      if (!baseById.has(lc.id)) merged.push(lc);
    }
  }
  const runs = new Map(
    (local.connections ?? []).flatMap((c) =>
      c.kind === 'sequence' && 'run' in c ? [[c.id, c.run] as const] : []
    )
  );
  return merged.map((c) =>
    c.kind === 'sequence' && runs.has(c.id) ? { ...c, run: runs.get(c.id) } : c
  );
}

const sharedConfig = (w: WidgetData): string =>
  stableStringify(scrubWidgetsPII([w])[0].config);

const withoutVersion = (w: WidgetData): WidgetData => {
  const { version: _version, ...rest } = w;
  return rest;
};

const mergeSharedWidget = (
  local: WidgetData,
  server: WidgetData,
  base: WidgetData
): WidgetData => {
  const merged = mergeWidget(
    withoutVersion(local),
    server,
    withoutVersion(base)
  );
  if (local.version === undefined && server.version === undefined) {
    return withoutVersion(merged);
  }
  const version =
    sharedConfig(merged) === sharedConfig(server)
      ? server.version
      : Math.max(local.version ?? 0, server.version ?? 0) + 1;
  return version === undefined
    ? withoutVersion(merged)
    : { ...merged, version };
};

export function mergeSharedWidgets(
  local: WidgetData[],
  server: WidgetData[],
  base: WidgetData[]
): WidgetData[] {
  const localById = new Map(local.map((w) => [w.id, w]));
  const baseById = new Map(base.map((w) => [w.id, w]));
  const serverIds = new Set(server.map((w) => w.id));

  const merged: WidgetData[] = [];
  for (const sw of server) {
    const lw = localById.get(sw.id);
    const bw = baseById.get(sw.id);
    if (!lw) {
      if (!bw) merged.push(sw);
      continue;
    }
    merged.push(bw ? mergeSharedWidget(lw, sw, bw) : lw);
  }
  for (const lw of local) {
    if (serverIds.has(lw.id)) continue;
    if (!baseById.has(lw.id)) merged.push(lw);
    // otherwise removed by a co-teacher
  }
  return merged;
}

const pickChanged = <T>(local: T, server: T, base: T): T =>
  stableStringify(local ?? null) !== stableStringify(base ?? null)
    ? local
    : server;

export function mergeSharedBoard(
  local: Dashboard,
  server: Dashboard,
  base: SharedBoardBaseline
): Pick<
  Dashboard,
  | 'widgets'
  | 'background'
  | 'settings'
  | 'globalStyle'
  | 'annotationOverlay'
  | 'connections'
> {
  const localInk = local.annotationOverlay?.objects ?? [];
  const inkChanged =
    stableStringify(localInk) !== stableStringify(base.annotationObjects);
  return {
    widgets: mergeSharedWidgets(local.widgets, server.widgets, base.widgets),
    background:
      pickChanged(local.background, server.background, base.background) ??
      local.background,
    settings: pickChanged(local.settings, server.settings, base.settings),
    globalStyle: pickChanged(
      local.globalStyle,
      server.globalStyle,
      base.globalStyle
    ),
    annotationOverlay:
      inkChanged && local.annotationOverlay
        ? {
            ...local.annotationOverlay,
            objects: mergeAnnotationObjects(
              localInk,
              server.annotationOverlay?.objects ?? [],
              base.annotationObjects
            ),
          }
        : (server.annotationOverlay ?? local.annotationOverlay),
    connections: mergeSharedConnections(local, server, base),
  };
}
