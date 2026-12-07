import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { logError } from '@/utils/logError';
import type { SupportNotesUnread } from '@/utils/supportStaff/contract';
import {
  deleteSupportNote,
  editSupportNote,
  getSupportNotesUnread,
  listSupportNotes,
  saveSupportNote,
  type SupportNotesSource,
} from '@/utils/supportStaff/notes';

/** Support notes need their own flag as well as `support-staff` (C24). */
export function useSupportNotesEnabled(): boolean {
  const { canAccessFeature } = useAuth();
  return canAccessFeature('support-staff') && canAccessFeature('support-notes');
}

/** The live source: the callables, and the signed-in writer's own Drive. */
export function useLiveSupportNotesSource(): SupportNotesSource {
  const { connectGoogleDrive, captureOfflineGrant } = useAuth();
  const { driveService } = useGoogleDrive();
  return useMemo(
    () => ({
      load: async (sid) => {
        const res = await listSupportNotes(sid);
        return { ...res, driveConnected: res.driveConnected && !!driveService };
      },
      save: (note) => {
        if (!driveService) throw new Error('Drive is not connected.');
        return saveSupportNote(driveService, note);
      },
      edit: (id, text) => {
        if (!driveService) throw new Error('Drive is not connected.');
        return editSupportNote(driveService, id, text);
      },
      remove: (id) => deleteSupportNote(driveService, id),
      connectDrive: async () => {
        if (!driveService) await connectGoogleDrive();
        return captureOfflineGrant();
      },
    }),
    [driveService, connectGoogleDrive, captureOfflineGrant]
  );
}

const NONE: SupportNotesUnread = { caseload: {}, supports: {} };
const FRESH_MS = 60_000;
let cached: {
  uid: string;
  at: number;
  data: Promise<SupportNotesUnread>;
} | null = null;

let version = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** The reader opened a student's notes, so every count on screen is read again. */
export function refreshSupportNotesUnread(): void {
  cached = null;
  version += 1;
  listeners.forEach((fn) => fn());
}

/** C17: unread notes per student; one call a minute at most, shared by the sidebar and both pages. */
export function useSupportNotesUnread(
  enabled: boolean,
  load: () => Promise<SupportNotesUnread> = getSupportNotesUnread
): SupportNotesUnread {
  const refreshed = useSyncExternalStore(subscribe, () => version);
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const [state, setState] = useState<{ uid: string; data: SupportNotesUnread }>(
    { uid: '', data: NONE }
  );
  useEffect(() => {
    if (!enabled || !uid) return;
    let live = true;
    const shared = load === getSupportNotesUnread;
    const fresh =
      shared && cached?.uid === uid && Date.now() - cached.at < FRESH_MS;
    const hit =
      fresh && cached ? cached : { uid, at: Date.now(), data: load() };
    if (shared) cached = hit;
    hit.data.then(
      (data) => live && setState({ uid, data }),
      (err: unknown) => {
        logError('supportNotes.unread', err);
        if (shared) cached = null;
      }
    );
    return () => {
      live = false;
    };
  }, [enabled, uid, load, refreshed]);
  return enabled && state.uid === uid ? state.data : NONE;
}
