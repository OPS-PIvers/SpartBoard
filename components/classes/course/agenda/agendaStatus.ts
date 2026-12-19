import { useCallback, useSyncExternalStore } from 'react';

export interface AgendaStatus {
  busy: boolean;
  error: string | null;
  open: boolean;
  savedFrom: number | null;
  creating: boolean;
}

const IDLE: AgendaStatus = {
  busy: false,
  error: null,
  open: false,
  savedFrom: null,
  creating: false,
};
const statuses = new Map<string, AgendaStatus>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function patchAgendaStatus(key: string, patch: Partial<AgendaStatus>) {
  statuses.set(key, { ...(statuses.get(key) ?? IDLE), ...patch });
  listeners.forEach((l) => l());
}

export function useAgendaStatus(
  key: string
): [AgendaStatus, (patch: Partial<AgendaStatus>) => void] {
  const status = useSyncExternalStore(
    subscribe,
    () => statuses.get(key) ?? IDLE
  );
  const patch = useCallback(
    (p: Partial<AgendaStatus>) => patchAgendaStatus(key, p),
    [key]
  );
  return [status, patch];
}

export function clearAgendaStatuses() {
  statuses.clear();
}
