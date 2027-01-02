import type { Dashboard, WidgetConnection, WidgetData } from '@/types';
import {
  LAYOUT_FIELDS,
  STYLE_FIELDS,
  anyFieldChanged as anyChanged,
  type MergeFieldKey,
} from '@/utils/widgetMergeFields';
import { stableStringify } from '@/utils/stableStringify';
import { withLaterUse } from '@/utils/widgetUse';

export interface SaveBaseline {
  widgets: WidgetData[];
  background: string;
  name: string;
  libraryOrder: string;
  settings: string;
  dashboardFields: Partial<Record<MergedDashboardField, string>>;
}

export const DASHBOARD_FIELDS = [
  'driveFileId',
  'thumbnailUrl',
  'globalStyle',
  'sharedGroups',
  'isDefault',
  'order',
  'collectionId',
  'isPinned',
  'linkedShareId',
  'linkedShareRole',
  'linkedShareHostName',
  'linkedShareHostUid',
  'linkedShareHostDashboardId',
  'linkedShareEnded',
  'annotationOverlay',
  'claudeEditedAt',
  'claudeAction',
  'claudeUnseen',
  'connections',
  'triggerClaims',
  'defaultRosterId',
] as const;

export type MergedDashboardField = (typeof DASHBOARD_FIELDS)[number];

export const serializeDashboardField = (value: unknown): string =>
  stableStringify(value ?? null);

const configChanged = (a: WidgetData, b: WidgetData) =>
  a.version !== undefined && b.version !== undefined
    ? a.version !== b.version
    : stableStringify(a.config) !== stableStringify(b.config);

type Config = Record<string, unknown>;

const sameValue = (a: unknown, b: unknown) =>
  stableStringify(a ?? null) === stableStringify(b ?? null);

const setOrDelete = (target: Config, key: string, value: unknown) => {
  if (value === undefined) delete target[key];
  else target[key] = value;
};

export function mergeConfigByKey(
  local: WidgetData['config'],
  server: WidgetData['config'],
  base: WidgetData['config'],
  keepLocalIfServerLacks: ReadonlySet<string> = new Set()
): { config: WidgetData['config']; baseline: WidgetData['config'] } {
  const l = local as Config;
  const s = server as Config;
  const b = base as Config;
  const config: Config = { ...s };
  const baseline: Config = { ...s };
  for (const key of new Set([...Object.keys(l), ...Object.keys(b)])) {
    const keepLocal =
      !sameValue(l[key], b[key]) ||
      (keepLocalIfServerLacks.has(key) && s[key] === undefined);
    if (!keepLocal) continue;
    setOrDelete(config, key, l[key]);
    setOrDelete(baseline, key, b[key]);
  }
  return {
    config: config,
    baseline: baseline,
  };
}

const pick = (w: WidgetData, fields: readonly MergeFieldKey[]) => {
  const out: Record<string, unknown> = {};
  for (const f of fields) out[f] = w[f];
  return out as Partial<WidgetData>;
};

export const mergeWidget = (
  local: WidgetData,
  server: WidgetData,
  base: WidgetData
): WidgetData => ({
  ...local,
  ...(configChanged(local, base)
    ? {
        config: mergeConfigByKey(local.config, server.config, base.config)
          .config,
      }
    : {
        config: server.config,
        version: server.version,
        configVersion: server.configVersion,
      }),
  ...(anyChanged(local, base, LAYOUT_FIELDS)
    ? {}
    : pick(server, LAYOUT_FIELDS)),
  ...(anyChanged(local, base, STYLE_FIELDS) ? {} : pick(server, STYLE_FIELDS)),
  ...(stableStringify(local.annotation) === stableStringify(base.annotation)
    ? { annotation: server.annotation }
    : {}),
  ...withLaterUse(local, server),
});

const mergeConnections = (
  local: readonly WidgetConnection[],
  server: readonly WidgetConnection[],
  base: readonly WidgetConnection[]
): WidgetConnection[] => {
  const serverById = new Map(server.map((c) => [c.id, c]));
  const baseById = new Map(base.map((c) => [c.id, c]));
  const localIds = new Set(local.map((c) => c.id));
  const kept = local.flatMap((mine) => {
    const theirs = serverById.get(mine.id);
    const before = baseById.get(mine.id);
    if (!theirs) return before ? [] : [mine];
    return [before && sameValue(mine, before) ? theirs : mine];
  });
  return [
    ...kept,
    ...server.filter((c) => !localIds.has(c.id) && !baseById.has(c.id)),
  ];
};

function mergeDashboardFields(
  merged: Dashboard,
  local: Dashboard,
  server: Dashboard,
  baseline: SaveBaseline
): void {
  const writable = merged as unknown as Record<string, unknown>;
  for (const field of DASHBOARD_FIELDS) {
    const base = baseline.dashboardFields[field];
    if (base === undefined) continue;
    if (serializeDashboardField(local[field]) === base) {
      writable[field] = server[field];
    } else if (field === 'connections') {
      const before = JSON.parse(base) as WidgetConnection[] | null;
      writable[field] = mergeConnections(
        local.connections ?? [],
        server.connections ?? [],
        before ?? []
      );
    }
  }
}

export function mergeDashboardForSave(
  local: Dashboard,
  server: Dashboard,
  baseline: SaveBaseline
): Dashboard {
  const serverById = new Map(server.widgets.map((w) => [w.id, w]));
  const baseById = new Map(baseline.widgets.map((w) => [w.id, w]));
  const localIds = new Set(local.widgets.map((w) => w.id));

  const widgets: WidgetData[] = [];
  for (const lw of local.widgets) {
    const sw = serverById.get(lw.id);
    const bw = baseById.get(lw.id);
    if (!sw) {
      if (!bw) widgets.push(lw);
      continue;
    }
    widgets.push(bw ? mergeWidget(lw, sw, bw) : lw);
  }
  for (const sw of server.widgets) {
    if (!localIds.has(sw.id) && !baseById.has(sw.id)) widgets.push(sw);
  }

  const merged: Dashboard = {
    ...local,
    widgets,
    background:
      local.background !== baseline.background
        ? local.background
        : server.background,
    name: local.name !== baseline.name ? local.name : server.name,
    libraryOrder:
      JSON.stringify(local.libraryOrder ?? []) !==
      (baseline.libraryOrder ?? '[]')
        ? local.libraryOrder
        : server.libraryOrder,
    settings:
      stableStringify(local.settings ?? {}) !== (baseline.settings ?? '{}')
        ? local.settings
        : server.settings,
  };

  mergeDashboardFields(merged, local, server, baseline);
  return merged;
}
