/**
 * PresetSubEmailsManager — admin UI for `/preset_sub_emails/{buildingId}`.
 *
 * Teachers picking a "Substitute (View-Only)" share see these emails as
 * one-click chips when configuring sub-Drive access in
 * ShareLinkCreatorModal. Admins manage them per building (one doc per
 * canonical building id, `{ emails: string[] }`).
 *
 * Structure: a top-level building picker plus a keyed `<BuildingPresetEditor>`
 * child — re-keying on building id resets the editor's local draft state
 * cleanly without setState-in-effect.
 */

import { tourAttr } from '@/config/tourAnchors';
import React, { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { GraduationCap, Mail, Plus, Save, Trash2 } from 'lucide-react';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import {
  BUILDINGS,
  canonicalBuildingId,
  canonicalizeBuildingIds,
} from '@/config/buildings';

const ORONO_EMAIL_REGEX = /^[^\s@]+@orono\.k12\.mn\.us$/i;

export const PresetSubEmailsManager: React.FC = () => {
  const adminBuildings = useAdminBuildings();
  const { roleId, buildingIds } = useAuth();
  const buildings = useMemo(() => {
    const list = (adminBuildings.length > 0 ? adminBuildings : BUILDINGS).map(
      (b) => ({ id: canonicalBuildingId(b.id), name: b.name })
    );
    // A building admin may only save presets for their own buildings.
    if (roleId !== 'building_admin') return list;
    const mine = canonicalizeBuildingIds(buildingIds ?? []);
    return list.filter((b) => mine.includes(b.id));
  }, [adminBuildings, roleId, buildingIds]);

  const [selectedBuildingId, setSelectedBuildingId] = useState<string>(
    () => buildings[0]?.id ?? ''
  );

  // Reconcile the selection when admin buildings finish loading (or change)
  // and the current pick is no longer in the available list — otherwise the
  // editor would read/write presets under a building id that is not shown
  // in the picker, and the user can't recover without a page reload.
  // In-render sync — see CLAUDE.md "Adjusting state while rendering".
  const fallbackBuildingId = buildings[0]?.id ?? '';
  const selectedBuildingPresent = buildings.some(
    (b) => b.id === selectedBuildingId
  );
  if (!selectedBuildingPresent && selectedBuildingId !== fallbackBuildingId) {
    setSelectedBuildingId(fallbackBuildingId);
  }

  return (
    <div className="p-6 max-w-3xl">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-lg bg-brand-blue-lighter/40 text-brand-blue-primary flex items-center justify-center">
          <GraduationCap className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Substitute presets
          </h2>
          <p className="text-xs text-slate-600">
            Shown as quick picks when sharing with a sub.
          </p>
        </div>
      </div>

      <div className="mb-4">
        <label
          htmlFor="preset-sub-building"
          className="block text-xs font-bold text-slate-700 mb-1"
        >
          Building
        </label>
        <select
          {...tourAttr('admin.sub-presets.building')}
          id="preset-sub-building"
          value={selectedBuildingId}
          onChange={(e) => setSelectedBuildingId(e.target.value)}
          className="w-full max-w-xs rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
        >
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {buildings.length === 0 && (
        <p className="text-xs text-slate-500 italic">No buildings to manage.</p>
      )}

      {selectedBuildingId && (
        <BuildingPresetEditor
          key={selectedBuildingId}
          buildingId={selectedBuildingId}
        />
      )}
    </div>
  );
};

interface Snapshot {
  emails: string[];
  /**
   * The raw Firestore array (string entries only, unnormalized) as of this
   * snapshot — used to compute `dirty` against, since `emails` is already
   * normalized/deduped and comparing draftEmails to it would always match
   * right after seeding, permanently disabling Save for a building whose
   * legacy data needs the normalization written back.
   */
  rawEmails: string[];
  loaded: boolean;
}

const BuildingPresetEditor: React.FC<{ buildingId: string }> = ({
  buildingId,
}) => {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState<Snapshot>({
    emails: [],
    rawEmails: [],
    loaded: false,
  });
  // Editable draft layered on top of the snapshot. Initialized empty; once
  // the first snapshot arrives, an in-render sync (below) seeds it with the
  // canonical list. Subsequent local edits live here.
  const [draftEmails, setDraftEmails] = useState<string[]>([]);
  const [draftSeededAt, setDraftSeededAt] = useState<number | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const ref = doc(db, 'preset_sub_emails', buildingId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const data = snap.data();
        // Normalize legacy mixed-case entries the same way usePresetSubEmails
        // does — otherwise a raw un-normalized value seeds draftEmails as-is,
        // and typing its lowercase replacement gets silently blocked by the
        // case-insensitive dedup check in addEmail below (correct dedup, but
        // no visible cue that the old entry is the reason). Drop
        // whitespace-only entries (mirrors usePresetSubEmails — see that
        // hook for the empty-chip failure mode this prevents) and dedup via
        // Set (the codebase's dedup convention elsewhere; O(n) vs the
        // previous indexOf-based O(n²) filter).
        const rawEmails = Array.isArray(data?.emails)
          ? (data.emails as unknown[]).filter(
              (v): v is string => typeof v === 'string'
            )
          : [];
        const list = [
          ...new Set(
            rawEmails
              .map((e) => e.trim().toLowerCase())
              .filter((e) => e.length > 0)
          ),
        ];
        setSnapshot({ emails: list, rawEmails, loaded: true });
      },
      (err) => {
        console.error('[PresetSubEmailsManager] snapshot error:', err);
        setSnapshot({ emails: [], rawEmails: [], loaded: true });
      }
    );
    return unsub;
  }, [buildingId]);

  // Seed the draft once when the first snapshot arrives (in-render sync —
  // see CLAUDE.md "Adjusting state while rendering"). Subsequent snapshots
  // don't overwrite local edits.
  if (snapshot.loaded && draftSeededAt === null) {
    setDraftEmails(snapshot.emails);
    // eslint-disable-next-line react-hooks/purity -- seed timestamp set once while adjusting state during render
    setDraftSeededAt(Date.now());
  }

  // Compares against the RAW Firestore array, not the already-normalized
  // snapshot.emails draftEmails is seeded from — comparing to the normalized
  // list would always match right after seeding, permanently disabling Save
  // for a building whose legacy data (case variants, whitespace, duplicates)
  // needs the normalized/deduped result written back to Firestore.
  const dirty = useMemo(() => {
    if (!snapshot.loaded) return false;
    if (draftEmails.length !== snapshot.rawEmails.length) return true;
    return draftEmails.some((e, i) => e !== snapshot.rawEmails[i]);
  }, [draftEmails, snapshot]);

  const addEmail = () => {
    const trimmed = emailInput.trim();
    if (!trimmed) return;
    if (!ORONO_EMAIL_REGEX.test(trimmed)) {
      setError('Must end with @orono.k12.mn.us');
      return;
    }
    // Normalize before dedup/store — Firestore and .includes() are case-sensitive.
    // Dedup check lives inside the functional updater (not against the outer
    // `draftEmails` closure) so two Add clicks in the same render tick can't
    // both pass the check against the same stale snapshot and both append —
    // same race this PR fixes in the share modals. draftEmails is always
    // seeded from the normalized snapshot and new entries are always stored
    // normalized, so a plain `===` is enough here (no per-comparison
    // toLowerCase needed).
    const normalized = trimmed.toLowerCase();
    setDraftEmails((prev) =>
      prev.some((e) => e === normalized) ? prev : [...prev, normalized]
    );
    setEmailInput('');
    // For the (lower-stakes, UI-only) decision of whether to clear a live
    // save-failure error, read draftEmails from the outer closure instead
    // of trying to observe the updater's outcome synchronously — React
    // does not invoke a functional updater inline when setState is called;
    // it runs later during the render pass, so a `let added` flag captured
    // inside the updater and read on the next line is always stale.
    // Without this check, setError(null) would fire unconditionally,
    // silently clearing a still-live save-failure error whenever a
    // duplicate Add no-ops instead of only on a genuine new entry.
    if (!draftEmails.includes(normalized)) setError(null);
  };

  const removeEmail = (email: string) => {
    setDraftEmails((prev) => prev.filter((e) => e !== email));
  };

  const save = async () => {
    if (!user?.uid) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'preset_sub_emails', buildingId),
        {
          emails: draftEmails,
          updatedAt: Date.now(),
          updatedBy: user.uid,
        },
        { merge: true }
      );
      setSavedAt(Date.now());
    } catch (err) {
      console.error('[PresetSubEmailsManager] save failed:', err);
      setError('Failed to save. Check Firestore rules and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!snapshot.loaded) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs font-bold text-slate-700 mb-2">
        {draftEmails.length} preset{' '}
        {draftEmails.length === 1 ? 'email' : 'emails'}
      </div>
      {draftEmails.length === 0 ? (
        <div className="text-xs text-slate-500 italic py-3">
          No presets yet. Add the first one below.
        </div>
      ) : (
        <ul className="space-y-1 mb-3">
          {draftEmails.map((email) => (
            <li
              key={email}
              className="flex items-center gap-2 rounded-md bg-slate-50 border border-slate-200 px-3 py-1.5 text-sm text-slate-700"
            >
              <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate flex-1">{email}</span>
              <button
                {...tourAttr('admin.sub-presets.remove-email')}
                type="button"
                onClick={() => removeEmail(email)}
                aria-label="Remove preset"
                className="shrink-0 text-slate-400 hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <input
          {...tourAttr('admin.sub-presets.email')}
          type="email"
          value={emailInput}
          onChange={(e) => {
            setEmailInput(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addEmail();
            }
          }}
          placeholder="ohssub@orono.k12.mn.us"
          className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
        />
        <button
          {...tourAttr('admin.sub-presets.add-email')}
          type="button"
          onClick={addEmail}
          className="shrink-0 inline-flex items-center gap-1 rounded-md bg-slate-100 hover:bg-slate-200 px-3 py-1.5 text-sm font-bold text-slate-700 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      <div className="mt-4 flex items-center justify-between">
        <div className="text-[11px] text-slate-500">
          {/* dirty first: savedAt is a one-shot flag that stays true across later edits. */}
          {dirty
            ? 'Unsaved changes'
            : savedAt
              ? `Saved ${new Date(savedAt).toLocaleTimeString()}`
              : ''}
        </div>
        <button
          {...tourAttr('admin.sub-presets.save')}
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className="inline-flex items-center gap-1.5 rounded-md bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold px-4 py-1.5 transition-colors disabled:opacity-50 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
};
