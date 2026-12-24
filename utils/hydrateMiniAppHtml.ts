import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { Dashboard, WidgetData } from '@/types';
import { logError } from '@/utils/logError';

const MAX_LIBRARY_READS = 60;
export const MAX_HYDRATED_BOARD_BYTES = 900_000;
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 200;

type LibraryDoc = Record<string, unknown>;
const libraryCache = new Map<string, { at: number; data: LibraryDoc }>();

const cacheKey = (ownerUid: string, id: string) => `${ownerUid}/${id}`;

const cached = (ownerUid: string, id: string): LibraryDoc | undefined => {
  const hit = libraryCache.get(cacheKey(ownerUid, id));
  if (!hit) return undefined;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    libraryCache.delete(cacheKey(ownerUid, id));
    return undefined;
  }
  return hit.data;
};

const remember = (ownerUid: string, id: string, data: LibraryDoc) => {
  if (libraryCache.size >= CACHE_MAX_ENTRIES) libraryCache.clear();
  libraryCache.set(cacheKey(ownerUid, id), { at: Date.now(), data });
};

export const clearMiniAppLibraryCache = () => libraryCache.clear();

const slimAppId = (widget: WidgetData): string | null => {
  if (widget.type !== 'miniApp') return null;
  const app = (widget.config as { activeApp?: unknown } | undefined)
    ?.activeApp as
    { id?: unknown; html?: unknown; htmlFile?: unknown } | null | undefined;
  if (!app || typeof app !== 'object') return null;
  if (app.html || app.htmlFile) return null;
  return typeof app.id === 'string' && app.id && !app.id.includes('/')
    ? app.id
    : null;
};

const LIBRARY_FIELDS = ['collectsResults', 'manifest', 'submitCheck'] as const;
const SLIM_ONLY_FIELDS: readonly string[] = [
  ...LIBRARY_FIELDS,
  'libraryOwnerUid',
];

const libraryFields = (lib: LibraryDoc): Record<string, unknown> =>
  Object.fromEntries(
    LIBRARY_FIELDS.filter((key) => lib[key] !== undefined).map((key) => [
      key,
      lib[key],
    ])
  );

const withoutLibraryFields = (
  app: Record<string, unknown>
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(app).filter(([key]) => !SLIM_ONLY_FIELDS.includes(key))
  );

const fillWidgets = (
  widgets: WidgetData[],
  lookup: (id: string) => LibraryDoc | undefined
): WidgetData[] => {
  let changed = false;
  const next = widgets.map((widget) => {
    const id = slimAppId(widget);
    const lib = id ? lookup(id) : undefined;
    if (!lib || typeof lib.html !== 'string') return widget;
    const config = widget.config as unknown as Record<string, unknown>;
    const activeApp = {
      ...withoutLibraryFields(config.activeApp as Record<string, unknown>),
      html: lib.html,
      ...(lib.htmlFile ? { htmlFile: lib.htmlFile } : {}),
      ...libraryFields(lib),
    };
    changed = true;
    return { ...widget, config: { ...config, activeApp } };
  });
  return changed ? next : widgets;
};

const slimIds = (widgets: WidgetData[]): string[] => [
  ...new Set(widgets.map(slimAppId).filter((id): id is string => !!id)),
];

export async function hydrateMiniAppHtml(
  widgets: WidgetData[],
  ownerUid: string | undefined
): Promise<WidgetData[]> {
  if (!ownerUid) return widgets;
  const ids = slimIds(widgets).slice(0, MAX_LIBRARY_READS);
  if (!ids.length) return widgets;

  const fetchOne = async (id: string) => {
    if (cached(ownerUid, id)) return;
    const snap = await getDoc(doc(db, 'users', ownerUid, 'miniapps', id));
    if (snap.exists()) remember(ownerUid, id, snap.data());
  };
  const results = await Promise.allSettled(ids.map(fetchOne));
  results.forEach((result) => {
    if (result.status === 'rejected') {
      logError('hydrateMiniAppHtml', result.reason, { ownerUid });
    }
  });

  return fillWidgets(widgets, (id) => cached(ownerUid, id));
}

export async function hydrateMiniAppConfig<T>(
  config: T,
  ownerUid: string | undefined
): Promise<T> {
  const holder = config as { activeApp?: unknown } | null | undefined;
  if (!holder || typeof holder !== 'object' || !holder.activeApp) return config;
  try {
    const widget = {
      id: 'live-config',
      type: 'miniApp',
      config,
    } as unknown as WidgetData;
    const [filled] = await hydrateMiniAppHtml([widget], ownerUid);
    return (filled?.config as unknown as T) ?? config;
  } catch (err) {
    logError('hydrateMiniAppConfig', err, { ownerUid });
    return config;
  }
}

export const jsonByteSize = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length;

const withinBudget = <T extends Dashboard>(
  board: T,
  next: T,
  budgetBytes: number,
  onTooLarge?: () => void
): T => {
  if (jsonByteSize(next) <= budgetBytes) {
    return next;
  }
  onTooLarge?.();
  return board;
};

export async function hydrateBoardMiniApps<T extends Dashboard>(
  board: T,
  ownerUid: string | undefined,
  budgetBytes = MAX_HYDRATED_BOARD_BYTES,
  onTooLarge?: () => void
): Promise<T> {
  if (!Array.isArray(board.widgets)) return board;
  const widgets = await hydrateMiniAppHtml(board.widgets, ownerUid);
  if (widgets === board.widgets) return board;
  return withinBudget(board, { ...board, widgets }, budgetBytes, onTooLarge);
}

export async function hydrateBoardListMiniApps<T extends Dashboard>(
  boards: T[],
  ownerUid: string | undefined,
  totalBudgetBytes = MAX_HYDRATED_BOARD_BYTES,
  onTooLarge?: () => void
): Promise<T[]> {
  const filled = await Promise.all(
    boards.map((board) =>
      hydrateBoardMiniApps(board, ownerUid, totalBudgetBytes, onTooLarge)
    )
  );
  let spareBytes = totalBudgetBytes - jsonByteSize(boards);
  return boards.map((board, index) => {
    const next = filled[index];
    if (next === board) return board;
    const addedBytes = jsonByteSize(next) - jsonByteSize(board);
    if (addedBytes > spareBytes) {
      onTooLarge?.();
      return board;
    }
    spareBytes -= addedBytes;
    return next;
  });
}

export function fillBoardMiniAppsFromCache<T extends Dashboard>(
  board: T,
  ownerUid: string | undefined,
  budgetBytes = MAX_HYDRATED_BOARD_BYTES
): T {
  if (!ownerUid || !Array.isArray(board.widgets)) return board;
  const widgets = fillWidgets(board.widgets, (id) => cached(ownerUid, id));
  if (widgets === board.widgets) return board;
  return withinBudget(board, { ...board, widgets }, budgetBytes);
}

export const hasSlimMiniApp = (board: Dashboard): boolean =>
  Array.isArray(board.widgets) && board.widgets.some((w) => !!slimAppId(w));

export function fillBoardMiniAppsFromWidgets<T extends Dashboard>(
  board: T,
  existing: unknown,
  budgetBytes = MAX_HYDRATED_BOARD_BYTES
): T {
  if (!Array.isArray(existing) || !Array.isArray(board.widgets)) return board;
  const byWidgetId = new Map<string, LibraryDoc>();
  const byAppId = new Map<string, LibraryDoc>();
  (existing as WidgetData[]).forEach((widget) => {
    if (widget?.type !== 'miniApp') return;
    const app = (widget.config as { activeApp?: unknown } | undefined)
      ?.activeApp as
      { id?: unknown; html?: unknown; htmlFile?: unknown } | null | undefined;
    if (!app || typeof app.id !== 'string' || typeof app.html !== 'string') {
      return;
    }
    if (!app.html) return;
    const entry = {
      id: app.id,
      html: app.html,
      htmlFile: app.htmlFile,
      ...libraryFields(app),
    };
    byWidgetId.set(widget.id, entry);
    if (!byAppId.has(app.id)) byAppId.set(app.id, entry);
  });
  if (!byAppId.size) return board;
  let changed = false;
  const next = board.widgets.map((widget) => {
    const appId = slimAppId(widget);
    if (!appId) return widget;
    const byWidget = byWidgetId.get(widget.id);
    const lib =
      byWidget && byWidget.id === appId ? byWidget : byAppId.get(appId);
    if (!lib) return widget;
    const filled = fillWidgets([widget], () => lib);
    if (filled[0] !== widget) changed = true;
    return filled[0];
  });
  if (!changed) return board;
  return withinBudget(board, { ...board, widgets: next }, budgetBytes);
}
