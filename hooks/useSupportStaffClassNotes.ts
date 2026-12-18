import { useCallback, useEffect, useState } from 'react';
import { listSupportStaffRequests } from '@/utils/supportStaff/adminApi';

export type SupportStaffClassNote = 'waiting' | 'new';

export const useSupportStaffClassNotes = (enabled: boolean) => {
  const [notes, setNotes] = useState<Map<string, SupportStaffClassNote>>(
    () => new Map()
  );
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    listSupportStaffRequests().then(
      (rows) => {
        if (!live) return;
        const next = new Map<string, SupportStaffClassNote>();
        for (const r of rows) {
          if (r.approval === 'pending') next.set(r.rosterId, 'waiting');
          else if (!next.has(r.rosterId)) next.set(r.rosterId, 'new');
        }
        setNotes(next);
      },
      () => {
        // No note is shown when the call fails; the dialog still lists everything.
      }
    );
    return () => {
      live = false;
    };
  }, [enabled, tick]);

  return {
    notes: enabled ? notes : new Map<string, SupportStaffClassNote>(),
    refresh,
  };
};
