import { useSyncExternalStore } from 'react';
import type { WidgetConnection } from '@/types';

export interface ConnectModeState {
  boardId: string;
  picks: string[];
  draft?: EditorDraft;
}

export interface EditorDraft {
  boardId: string;
  connections: WidgetConnection[];
  replaces: string[];
}

export interface ConnectionsUiState {
  connectMode: ConnectModeState | null;
  editor: EditorDraft | null;
  highlightedId: string | null;
  highlightedWidgetId: string | null;
}

let state: ConnectionsUiState = {
  connectMode: null,
  editor: null,
  highlightedId: null,
  highlightedWidgetId: null,
};
const listeners = new Set<() => void>();

export const connectionsUi = {
  get: (): ConnectionsUiState => state,
  set: (patch: Partial<ConnectionsUiState>): void => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe: (l: () => void): (() => void) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

export function useConnectionsUi<T>(selector: (s: ConnectionsUiState) => T): T {
  return useSyncExternalStore(
    connectionsUi.subscribe,
    () => selector(state),
    () => selector(state)
  );
}

export const startConnectMode = (
  boardId: string,
  firstWidgetId: string | null,
  draft?: EditorDraft
): void =>
  connectionsUi.set({
    connectMode: {
      boardId,
      picks: firstWidgetId ? [firstWidgetId] : [],
      ...(draft && { draft }),
    },
    editor: null,
  });

export const pickInConnectMode = (widgetId: string): void => {
  const mode = state.connectMode;
  if (!mode) return;
  const last = mode.picks[mode.picks.length - 1];
  if (last === widgetId) {
    connectionsUi.set({
      connectMode: { ...mode, picks: mode.picks.slice(0, -1) },
    });
    return;
  }
  connectionsUi.set({
    connectMode: { ...mode, picks: [...mode.picks, widgetId] },
  });
};

export const cancelConnectMode = (): void => {
  const draft = state.connectMode?.draft;
  connectionsUi.set({ connectMode: null, editor: draft ?? null });
};

export const openConnectionEditor = (
  boardId: string,
  connection: WidgetConnection,
  all: WidgetConnection[]
): void => {
  const stepWidgets =
    connection.kind === 'sequence'
      ? new Set(
          connection.steps.flatMap((s) => s.actions.map((a) => a.widgetId))
        )
      : new Set<string>();
  const related = all.filter(
    (c) =>
      c.kind === 'follow' &&
      c.id !== connection.id &&
      stepWidgets.has(c.leaderId)
  );
  const connections = [connection, ...related];
  connectionsUi.set({
    editor: {
      boardId,
      connections,
      replaces: connections.map((c) => c.id),
    },
    connectMode: null,
  });
};
