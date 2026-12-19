import { TextField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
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
import { Select } from '@/components/common/Select';

const ORONO_EMAIL_REGEX = /^[^\s@]+@orono\.k12\.mn\.us$/i;

export const PresetSubEmailsManager: React.FC = () => {
  const adminBuildings = useAdminBuildings();
  const { roleId, buildingIds } = useAuth();
  const buildings = useMemo(() => {
    const list = (adminBuildings.length > 0 ? adminBuildings : BUILDINGS).map(
      (b) => ({ id: canonicalBuildingId(b.id), name: b.name })
    );
    if (roleId !== 'building_admin') return list;
    const mine = canonicalizeBuildingIds(buildingIds ?? []);
    return list.filter((b) => mine.includes(b.id));
  }, [adminBuildings, roleId, buildingIds]);

  const [selectedBuildingId, setSelectedBuildingId] = useState<string>(
    () => buildings[0]?.id ?? ''
  );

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
        <Select
          anchor={tourAttr('admin.sub-presets.building')}
          id="preset-sub-building"
          value={selectedBuildingId}
          onChange={(next) => setSelectedBuildingId(next)}
          className="max-w-xs"
        >
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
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

  if (snapshot.loaded && draftSeededAt === null) {
    setDraftEmails(snapshot.emails);
    // eslint-disable-next-line react-hooks/purity -- seed timestamp set once while adjusting state during render
    setDraftSeededAt(Date.now());
  }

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
    const normalized = trimmed.toLowerCase();
    setDraftEmails((prev) =>
      prev.some((e) => e === normalized) ? prev : [...prev, normalized]
    );
    setEmailInput('');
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
        <TextField
          anchor={tourAttr('admin.sub-presets.email')}
          type="email"
          value={emailInput}
          onChange={(v) => {
            setEmailInput(v);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addEmail();
            }
          }}
          placeholder="ohssub@orono.k12.mn.us"
          className="flex-1"
        />
        <Button
          {...tourAttr('admin.sub-presets.add-email')}
          type="button"
          onClick={addEmail}
          variant="secondary"
          textCase="sentence"
          className="shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </Button>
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
        <Button
          {...tourAttr('admin.sub-presets.save')}
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          textCase="sentence"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
};
