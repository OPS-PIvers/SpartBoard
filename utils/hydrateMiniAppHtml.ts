import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { Dashboard, WidgetData } from '@/types';
import { logError } from '@/utils/logError';

const MAX_LIBRARY_READS = 60;
export const MAX_HYDRATED_BOARD_BYTES = 900_000;

const slimAppId = (widget: WidgetData): string | null => {
  if (widget.type !== 'miniApp') return null;
  const app = (widget.config as { activeApp?: unknown } | undefined)
    ?.activeApp as
    { id?: unknown; html?: unknown; htmlFile?: unknown } | null | undefined;
  if (!app || typeof app !== 'object') return null;
  if (app.html || app.htmlFile) return null;
  return typeof app.id === 'string' && app.id ? app.id : null;
};

export async function hydrateMiniAppHtml(
  widgets: WidgetData[],
  ownerUid: string | undefined
): Promise<WidgetData[]> {
  if (!ownerUid) return widgets;
  const ids = [
    ...new Set(widgets.map(slimAppId).filter((id): id is string => !!id)),
  ].slice(0, MAX_LIBRARY_READS);
  if (!ids.length) return widgets;

  const found = new Map<string, Record<string, unknown>>();
  const results = await Promise.allSettled(
    ids.map((id) => getDoc(doc(db, 'users', ownerUid, 'miniapps', id)))
  );
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      logError('hydrateMiniAppHtml', result.reason, { ownerUid });
    } else if (result.value.exists()) {
      found.set(ids[i], result.value.data());
    }
  });

  if (!found.size) return widgets;

  return widgets.map((widget) => {
    const id = slimAppId(widget);
    const lib = id ? found.get(id) : undefined;
    if (!lib || typeof lib.html !== 'string') return widget;
    const config = widget.config as unknown as Record<string, unknown>;
    const activeApp = {
      ...(config.activeApp as Record<string, unknown>),
      html: lib.html,
      ...(lib.htmlFile ? { htmlFile: lib.htmlFile } : {}),
    };
    return { ...widget, config: { ...config, activeApp } };
  });
}

export async function hydrateBoardMiniApps<T extends Dashboard>(
  board: T,
  ownerUid: string | undefined
): Promise<T> {
  if (!Array.isArray(board.widgets)) return board;
  const widgets = await hydrateMiniAppHtml(board.widgets, ownerUid);
  if (widgets === board.widgets) return board;
  const next = { ...board, widgets };
  return JSON.stringify(next).length > MAX_HYDRATED_BOARD_BYTES ? board : next;
}
