import { tsToMillis } from '@/utils/plc';
import {
  isPlcRouteSection,
  resolvePlcSection,
  type PlcSectionId,
} from '@/components/plc/sections';
import type { PlcPresenceEntry } from '@/context/usePlcContext';

export const PRESENCE_FRESH_WINDOW_MS = 90_000;

function narrowSection(section: string): PlcSectionId {
  return isPlcRouteSection(section) ? resolvePlcSection(section) : 'home';
}

export function parsePresence(
  id: string,
  data: Record<string, unknown>
): PlcPresenceEntry | null {
  if (
    typeof data.uid !== 'string' ||
    typeof data.displayName !== 'string' ||
    typeof data.section !== 'string'
  ) {
    return null;
  }
  return {
    uid: id,
    displayName: data.displayName,
    section: narrowSection(data.section),
    lastActiveAt: tsToMillis(data.lastActiveAt),
  };
}

export function filterWhoIsHere(
  entries: readonly PlcPresenceEntry[],
  now: number = Date.now()
): PlcPresenceEntry[] {
  return entries.filter(
    (e) => now - e.lastActiveAt <= PRESENCE_FRESH_WINDOW_MS
  );
}

export type { PlcPresenceEntry };
