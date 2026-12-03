/**
 * usePresetSubEmails — subscribes to `/preset_sub_emails/{buildingId}` so
 * the ShareLinkCreatorModal's sub-email picker can suggest the building's
 * generic sub accounts (e.g. ohssub@orono.k12.mn.us).
 *
 * Doc shape: `{ emails: string[], updatedAt: number, updatedBy: string }`.
 * Missing docs resolve to an empty list; admins seed them via
 * `components/admin/PresetSubEmailsManager`.
 */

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
        // Normalize once at the source (trim + lowercase) so every consumer
        // gets an already-canonical value — Firestore array membership and
        // downstream `.includes()` checks are exact-match, and a legacy or
        // hand-typed preset can carry stray whitespace/casing. Drop
        // whitespace-only entries after normalizing — a Firestore entry of
        // '   ' would otherwise trim to '', pass dedup as the first
        // occurrence, and reach every consumer as an invisible, permanently
        // enabled, inert chip (isValidOronoEmail('') is false, so the
        // add-click always no-ops). Dedup via Set (matches the codebase's
        // dedup convention elsewhere) after normalizing: legacy case-variant
        // entries (e.g. 'Sub@x' and 'sub@x') would otherwise collapse to
        // identical strings, producing duplicate React keys and two inert
        // chips for one real mailbox.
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

  // Derive state during render so we never need a setState-in-effect reset
  // when buildingId changes (or clears).
  if (!buildingId) return { emails: [], loading: false };
  const canonical = canonicalBuildingId(buildingId);
  if (!snapshot || snapshot.buildingId !== canonical) {
    return { emails: [], loading: true };
  }
  return { emails: snapshot.emails, loading: false };
}

/** Trimmed, lowercased preset emails from every building doc, for marking which users are subs. */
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

/** Every building's preset sub emails; empty and unsubscribed while `enabled` is false. */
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
