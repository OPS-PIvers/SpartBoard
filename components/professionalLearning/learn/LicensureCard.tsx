import React, { useContext, useState } from 'react';
import { Pencil } from 'lucide-react';
import { AuthContext } from '@/context/AuthContextValue';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { FieldShell } from '@/components/common/FieldShell';
import { Select } from '@/components/common/Select';
import { DraftNumberField } from '@/components/admin/DraftNumberField';
import { fieldClass } from '@/components/common/fieldStyles';
import { logError } from '@/utils/logError';
import {
  MANDATORY_TOPICS,
  type MandatoryTopic,
} from '@/config/professionalLearningModules';
import {
  MAX_APPROVED_HOURS,
  licensureStatus,
  type LicenseTier,
  type LicensureProfile,
} from '@/config/professionalLearningLicensure';
import type { LearningRecord } from '@/config/professionalLearningRecords';
import { removeMyLicensure, saveMyLicensure } from '../data/licensure';

const topicNames = (ids: readonly string[]) =>
  MANDATORY_TOPICS.filter((t) => ids.includes(t.id)).map((t) => t.label);

const hoursValue = (v: number) =>
  Math.min(MAX_APPROVED_HOURS, Math.max(0, Math.round(v * 4) / 4));

const dateLabel = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const Figure: React.FC<{ label: string; value: number; tone?: string }> = ({
  label,
  value,
  tone = 'text-slate-900',
}) => (
  <div className="flex flex-col">
    <span className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</span>
    <span className="text-xs font-medium text-slate-600">{label}</span>
  </div>
);

interface Draft {
  tier: LicenseTier;
  renewalDate: string;
  approvedHours: number;
  topicsDone: MandatoryTopic[];
}

const EMPTY: Draft = {
  tier: 3,
  renewalDate: '',
  approvedHours: 0,
  topicsDone: [],
};

/** The licensure details form; only its owner ever reads what it saves (L19). */
const LicensureForm: React.FC<{
  profile: LicensureProfile | null;
  onDone: () => void;
  save: (profile: LicensureProfile) => Promise<void>;
  remove: () => Promise<void>;
}> = ({ profile, onDone, save, remove }) => {
  const [draft, setDraft] = useState<Draft>(profile ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const submit = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.renewalDate)) {
      setError('Select your renewal date.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const hoursChanged =
        !profile || profile.approvedHours !== draft.approvedHours;
      await save({
        ...draft,
        hoursUpdatedAt: hoursChanged
          ? Date.now()
          : (profile?.hoursUpdatedAt ?? 0),
      });
      onDone();
    } catch (err) {
      logError('ProfessionalLearning licensure save', err);
      setError('Your license details couldn’t be saved. Try again.');
      setBusy(false);
    }
  };

  const drop = async () => {
    setBusy(true);
    setError('');
    try {
      await remove();
      onDone();
    } catch (err) {
      logError('ProfessionalLearning licensure remove', err);
      setError('Your license details couldn’t be removed. Try again.');
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <FieldShell label="License tier">
          <Select
            value={String(draft.tier)}
            onChange={(v) => set({ tier: v === '4' ? 4 : 3 })}
            options={[
              { value: '3', label: 'Tier 3' },
              { value: '4', label: 'Tier 4' },
            ]}
            aria-label="License tier"
            className="w-full"
            anchor={tourAttr('learning.licensure-tier')}
          />
        </FieldShell>
        <FieldShell label="Renewal date">
          <input
            type="date"
            value={draft.renewalDate}
            onChange={(e) => set({ renewalDate: e.target.value })}
            aria-label="Renewal date"
            className={fieldClass()}
            {...tourAttr('learning.licensure-renewal')}
          />
        </FieldShell>
        <FieldShell label="Approved hours">
          <DraftNumberField
            value={draft.approvedHours}
            min={0}
            max={MAX_APPROVED_HOURS}
            step={0.25}
            aria-label="Approved hours"
            title="Copy this number from Keep Certified."
            className={fieldClass()}
            normalize={hoursValue}
            onCommit={(v) => set({ approvedHours: hoursValue(v) })}
            {...tourAttr('learning.licensure-hours')}
          />
        </FieldShell>
      </div>
      <FieldShell label="Mandatory topics finished">
        <ChecklistSelect
          className="w-full"
          label="Mandatory topics finished"
          options={MANDATORY_TOPICS.map((t) => ({ id: t.id, label: t.label }))}
          selected={draft.topicsDone}
          onToggle={(id, on) =>
            set({
              topicsDone: MANDATORY_TOPICS.map((t) => t.id).filter((t) =>
                t === id ? on : draft.topicsDone.includes(t)
              ),
            })
          }
          emptyText="None"
          anchor={tourAttr('learning.licensure-topics')}
        />
      </FieldShell>
      <p className="text-xs text-slate-600">Only you can see these details.</p>
      {error && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          textCase="sentence"
          isLoading={busy}
          disabled={busy}
          {...tourAttr('learning.licensure-save')}
        >
          Save
        </Button>
        <Button
          variant="quiet"
          textCase="sentence"
          disabled={busy}
          onClick={onDone}
          {...tourAttr('learning.licensure-cancel')}
        >
          Cancel
        </Button>
        {profile && (
          <Button
            variant="ghost-danger"
            textCase="sentence"
            className="ml-auto"
            disabled={busy}
            onClick={() => void drop()}
            {...tourAttr('learning.licensure-remove')}
          >
            Remove license details
          </Button>
        )}
      </div>
    </form>
  );
};

/** Renewal hours and mandatory topics from the private licensure profile plus SpartBoard records (L19). */
export const LicensureCard: React.FC<{
  profile: LicensureProfile | null;
  records: readonly LearningRecord[];
}> = ({ profile, records }) => {
  const auth = useContext(AuthContext);
  const uid = auth?.user?.uid ?? '';
  const email = auth?.user?.email ?? '';
  const [editing, setEditing] = useState(false);

  const frame = (children: React.ReactNode) => (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      {children}
    </section>
  );

  if (editing) {
    return frame(
      <>
        <h2 className="text-sm font-semibold text-slate-900">
          License renewal
        </h2>
        <LicensureForm
          profile={profile}
          onDone={() => setEditing(false)}
          save={(p) => saveMyLicensure(uid, email, p)}
          remove={() => removeMyLicensure(uid)}
        />
      </>
    );
  }

  if (!profile) {
    return frame(
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-sm font-semibold text-slate-900">
            License renewal
          </h2>
          <p className="text-sm text-slate-600">
            Track your renewal hours and mandatory topics.
          </p>
        </div>
        <Button
          variant="outline"
          textCase="sentence"
          onClick={() => setEditing(true)}
          {...tourAttr('learning.licensure-add')}
        >
          Add license details
        </Button>
      </div>
    );
  }

  const status = licensureStatus(profile, records);
  const approvedShare = Math.min(
    100,
    (status.approved / status.required) * 100
  );
  const pendingShare = Math.min(
    100 - approvedShare,
    (status.pending / status.required) * 100
  );
  return frame(
    <>
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-sm font-semibold text-slate-900">
            License renewal
          </h2>
          <p className="text-sm text-slate-600">
            {`Tier ${profile.tier} · Renews ${dateLabel(profile.renewalDate)} · ${status.required} hours needed`}
          </p>
        </div>
        <Button
          variant="quiet"
          size="sm"
          textCase="sentence"
          icon={<Pencil className="h-4 w-4" aria-hidden />}
          onClick={() => setEditing(true)}
          {...tourAttr('learning.licensure-edit')}
        >
          Edit
        </Button>
      </div>
      <div className="flex flex-wrap gap-8">
        <Figure label="Approved" value={status.approved} />
        <Figure
          label="Submitted, pending"
          value={status.pending}
          tone="text-brand-blue-light"
        />
        <Figure label="Still needed" value={status.stillNeeded} />
      </div>
      <div
        className="flex h-2.5 overflow-hidden rounded-full bg-slate-200"
        aria-hidden
      >
        <span
          className="h-full bg-brand-blue-primary"
          style={{ width: `${approvedShare}%` }}
        />
        <span
          className="h-full bg-brand-blue-light opacity-60"
          style={{ width: `${pendingShare}%` }}
        />
      </div>
      <div className="flex flex-col gap-1 text-sm">
        {status.topicsNeeded.length === 0 ? (
          <p className="text-slate-700">Every mandatory topic is covered.</p>
        ) : (
          <p className="text-slate-700">
            <span className="font-semibold text-slate-900">
              Topics still needed:
            </span>{' '}
            {topicNames(status.topicsNeeded).join(', ')}
          </p>
        )}
        {status.pendingTopics.length > 0 && (
          <p className="text-slate-600">
            <span className="font-semibold text-slate-700">
              Submitted, pending:
            </span>{' '}
            {topicNames(status.pendingTopics).join(', ')}
          </p>
        )}
      </div>
    </>
  );
};
