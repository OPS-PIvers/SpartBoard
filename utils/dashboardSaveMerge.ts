import type { Dashboard, WidgetData } from '@/types';
import {
  LAYOUT_FIELDS,
  STYLE_FIELDS,
  anyFieldChanged as anyChanged,
  type MergeFieldKey,
} from '@/utils/widgetMergeFields';
import { stableStringify } from '@/utils/stableStringify';
import { withLaterUse } from '@/utils/widgetUse';

/**
 * The last state this device knew the server to hold, used to tell its own
 * edits apart from another device's. Widgets here must be PII-scrubbed the
 * same way the saved document is, or every un-versioned widget carrying a
 * roster would read as locally changed on every save.
 */
export interface SaveBaseline {
  widgets: WidgetData[];
  background: string;
  name: string;
  libraryOrder: string;
  settings: string;
  /** JSON of each DASHBOARD_FIELDS value as this device last saw it. */
  dashboardFields: Partial<Record<MergedDashboardField, string>>;
}

/**
 * Board-level fields the merge resolves against the baseline, on top of
 * `widgets`/`background`/`name`/`libraryOrder`/`settings`, which have their own
 * baseline entries because the snapshot merge shares them. Several of these are
 * written by targeted `updateDoc` calls (pinBoard, moveBoardToCollection) or by
 * the reorder batch, so a stale autosave would otherwise revert them.
 *
 * Deliberately absent, and last-write-wins from the local copy: `viewportWidth`
 * and `viewportHeight` (device-local — each device records its own, and
 * adopting another's would mis-scale the proportional layout); and the
 * immutable `id`/`createdAt` plus the write's own `updatedAt`.
 */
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
  'linkedShareEnded',
  // Board ink is persistent state (PR #2820), so it needs the same
  // baseline-and-merge treatment as background/name.
  'annotationOverlay',
  // Written by the connector; a stale autosave must not drop them.
  'claudeEditedAt',
  'claudeAction',
  'claudeUnseen',
  'connections',
  // Written by a claim transaction; a stale autosave must not undo a claim.
  'triggerClaims',
  // Set when a widget picks a class; another device's pick must survive a stale autosave.
  'defaultRosterId',
] as const;

export type MergedDashboardField = (typeof DASHBOARD_FIELDS)[number];

/**
 * `undefined` and `null` must serialize alike so an absent field isn't a
 * change. Key-stable, or a Firestore-echoed object (whose map keys come back
 * alphabetized) reads as a local edit and clobbers a genuine remote one —
 * the same bug class fixed in PR #2843 and #2876 for the sibling comparisons
 * in DashboardContext.tsx.
 */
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

// Per-key three-way merge: locally changed keys win, the rest take the server's; also returns the matching baseline.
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

// Field-group three-way merge of one widget: locally changed groups win, the rest take the server's.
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

/** Fold a newer server copy into the local board so a save never overwrites edits this device has not seen. */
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
      if (!bw) widgets.push(lw); // added here, not yet on the server
      continue; // deleted on another device
    }
    widgets.push(bw ? mergeWidget(lw, sw, bw) : lw);
  }
  for (const sw of server.widgets) {
    if (!localIds.has(sw.id) && !baseById.has(sw.id)) widgets.push(sw); // added elsewhere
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
    // settings is a map, unlike the ordered libraryOrder array, so it needs the stable (key-sorted) compare or a Firestore-echoed reorder reads as a local edit forever.
    settings:
      stableStringify(local.settings ?? {}) !== (baseline.settings ?? '{}')
        ? local.settings
        : server.settings,
  };

  // Same rule as the four above: a field this device hasn't touched since its
  // last save takes the server value. A field missing from the baseline keeps
  // local, so an older baseline can never discard an edit.
  const writable = merged as unknown as Record<string, unknown>;
  for (const field of DASHBOARD_FIELDS) {
    const base = baseline.dashboardFields[field];
    if (base === undefined) continue;
    if (serializeDashboardField(local[field]) === base) {
      writable[field] = server[field];
    }
  }

  return merged;
}
