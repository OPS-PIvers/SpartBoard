import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { canonicalBuildingId } from '@/config/buildings';

interface PresetSubEmailsState {
  emails: string[];
  loading: boolean;
}

interface Snapshot {
  emails: string[];
  buildingId: string;
}

export function usePresetSubEmails(buildingId: string): PresetSubEmailsState {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  useEffect(() => {
    if (!buildingId) return;
    const canonical = canonicalBuildingId(buildingId);
    const ref = doc(db, 'preset_sub_emails', canonical);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const data = snap.data();
        const emails = Array.isArray(data?.emails)
          ? [
              ...new Set(
                (data.emails as unknown[])
                  .filter((v): v is string => typeof v === 'string')
                  .map((e) => e.trim().toLowerCase())
                  .filter((e) => e.length > 0)
              ),
            ]
          : [];
        setSnapshot({ emails, buildingId: canonical });
      },
      (err) => {
        console.error('[usePresetSubEmails] snapshot error:', err);
        setSnapshot({ emails: [], buildingId: canonical });
      }
    );
    return unsub;
  }, [buildingId]);

  if (!buildingId) return { emails: [], loading: false };
  const canonical = canonicalBuildingId(buildingId);
  if (!snapshot || snapshot.buildingId !== canonical) {
    return { emails: [], loading: true };
  }
  return { emails: snapshot.emails, loading: false };
}

export function presetSubEmailSet(
  docs: readonly { emails?: unknown }[]
): ReadonlySet<string> {
  const out = new Set<string>();
  for (const d of docs) {
    if (!Array.isArray(d.emails)) continue;
    for (const e of d.emails as unknown[]) {
      if (typeof e !== 'string') continue;
      const email = e.trim().toLowerCase();
      if (email) out.add(email);
    }
  }
  return out;
}

const NO_EMAILS: ReadonlySet<string> = new Set();

export function useAllPresetSubEmails(enabled: boolean): ReadonlySet<string> {
  const [emails, setEmails] = useState<ReadonlySet<string>>(NO_EMAILS);
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      collection(db, 'preset_sub_emails'),
      (snap) => setEmails(presetSubEmailSet(snap.docs.map((d) => d.data()))),
      (err) => {
        console.error('[useAllPresetSubEmails] snapshot error:', err);
        setEmails(NO_EMAILS);
      }
    );
  }, [enabled]);
  return enabled ? emails : NO_EMAILS;
}
