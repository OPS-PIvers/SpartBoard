import { useSyncExternalStore } from 'react';
import type { WidgetType } from '@/types';
import type {
  ImportInboxItem,
  ImportTarget,
} from '@/functions/src/shared/import/contract';
import type { ConversionInput } from '@/utils/import/aiConversion';

export interface PendingSource {
  file?: File;
  url?: string;
  text?: string;
  title?: string;
  sourceUrl?: string;
  platform?: string;
  inboxItem?: ImportInboxItem;
  conversion?: ConversionInput;
  readFromLink?: boolean;
}

export interface ImportHandoff {
  id: string;
  widgetId: string;
  widgetType: WidgetType;
  target: ImportTarget;
  source: PendingSource;
  onSaved?: () => void;
  onCancelled?: () => void;
}

export interface ImportDropPoint {
  x: number;
  y: number;
}

export interface ImportScreenRequest {
  source?: PendingSource;
  dropPoint?: ImportDropPoint;
}

type Listener = () => void;

let handoffs: readonly ImportHandoff[] = [];
let screen: (ImportScreenRequest & { openId: number }) | null = null;
let openCount = 0;
const listeners = new Set<Listener>();

const emit = (): void => {
  for (const l of listeners) l();
};

const subscribe = (l: Listener): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function openImportScreen(request: ImportScreenRequest = {}): void {
  openCount += 1;
  screen = { ...request, openId: openCount };
  emit();
}

export function closeImportScreen(): void {
  if (!screen) return;
  screen = null;
  emit();
}

export function useImportScreenRequest():
  (ImportScreenRequest & { openId: number }) | null {
  return useSyncExternalStore(subscribe, () => screen);
}

export function offerImportHandoff(offer: Omit<ImportHandoff, 'id'>): void {
  const handoff: ImportHandoff = { ...offer, id: crypto.randomUUID() };
  handoffs = [
    ...handoffs.filter((h) => h.widgetId !== handoff.widgetId),
    handoff,
  ];
  emit();
}

export function takeImportHandoff(widgetId: string): ImportHandoff | null {
  const found = handoffs.find((h) => h.widgetId === widgetId) ?? null;
  if (!found) return null;
  handoffs = handoffs.filter((h) => h !== found);
  emit();
  return found;
}

export function completeImportHandoff(widgetId: string): void {
  takeImportHandoff(widgetId)?.onSaved?.();
}

export function cancelImportHandoff(widgetId: string): void {
  takeImportHandoff(widgetId)?.onCancelled?.();
}

export function useImportHandoff(widgetId: string): ImportHandoff | null {
  return useSyncExternalStore(
    subscribe,
    () => handoffs.find((h) => h.widgetId === widgetId) ?? null
  );
}

export function resetImportHandoffsForTest(): void {
  handoffs = [];
  screen = null;
  emit();
}
