import type { WidgetData } from '@/types';

// How long after a save settles its widget ids still count as this tab's own writes.
export const RECENTLY_SAVED_WIDGET_TTL_MS = 30_000;

interface Entry {
  inFlight: number;
  until: number;
  // A snapshot holding the id arrived after its last save settled.
  echoed: boolean;
}

// Widget ids each board save sent, so a snapshot can tell this tab's delete from another device's add.
export class RecentlySavedWidgetIds {
  private readonly boards = new Map<string, Map<string, Entry>>();

  constructor(private readonly now: () => number = Date.now) {}

  // Marks the ids as being saved; call the returned function once the save settles.
  begin(boardId: string, widgetIds: readonly string[]): () => void {
    const board = this.boards.get(boardId) ?? new Map<string, Entry>();
    this.boards.set(boardId, board);
    for (const id of widgetIds) {
      const entry = board.get(id) ?? { inFlight: 0, until: 0, echoed: false };
      entry.inFlight++;
      entry.echoed = false;
      board.set(id, entry);
    }
    let settled = false;
    return () => {
      if (settled) return;
      settled = true;
      const until = this.now() + RECENTLY_SAVED_WIDGET_TTL_MS;
      for (const id of widgetIds) {
        const entry = board.get(id);
        if (!entry) continue;
        entry.inFlight = Math.max(0, entry.inFlight - 1);
        entry.until = Math.max(entry.until, until);
      }
    };
  }

  has(boardId: string, widgetId: string): boolean {
    const board = this.boards.get(boardId);
    const entry = board?.get(widgetId);
    if (!board || !entry) return false;
    if (entry.inFlight > 0 || entry.until > this.now()) return true;
    board.delete(widgetId);
    return false;
  }

  // Forgets echoed ids the snapshot dropped while this tab still had them, since that removal came from elsewhere.
  forgetRemovedElsewhere(
    boardId: string,
    server: readonly WidgetData[],
    local: readonly WidgetData[]
  ): void {
    const board = this.boards.get(boardId);
    if (!board) return;
    const serverIds = new Set(server.map((w) => w.id));
    for (const id of serverIds) {
      const entry = board.get(id);
      if (entry && entry.inFlight === 0) entry.echoed = true;
    }
    for (const lw of local) {
      // Before the server echoes a save, an older snapshot can still lack the id.
      if (!serverIds.has(lw.id) && board.get(lw.id)?.echoed)
        board.delete(lw.id);
    }
  }

  clear(): void {
    this.boards.clear();
  }
}

// Server widgets this tab saved and has since deleted, added to `saved` so the merge reads them as local deletes.
export function withRecentlyDeletedWidgets(
  saved: readonly WidgetData[],
  server: readonly WidgetData[],
  local: readonly WidgetData[],
  wasSavedHere: (widgetId: string) => boolean
): WidgetData[] {
  const known = new Set([...saved, ...local].map((w) => w.id));
  const deleted = server.filter(
    (sw) => !known.has(sw.id) && wasSavedHere(sw.id)
  );
  return deleted.length > 0 ? [...saved, ...deleted] : [...saved];
}
