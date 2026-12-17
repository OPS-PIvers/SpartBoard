import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { OPERATOR_ORG_ID } from '@/config/organization';
import { useOrgMembers } from '@/hooks/useOrgMembers';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { Spinner } from '@/components/common/Spinner';
import { StaffEmailInput } from '@/components/common/StaffEmailInput';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { logError } from '@/utils/logError';
import {
  LEARNING_ROLE_LABELS,
  MAX_POSITIONS,
  MAX_TAGS,
  newPositionId,
  parsePositionsCsv,
  positionByName,
  staffEmailOf,
  type LearningRole,
  type LearningRoleEntry,
  type StaffPosition,
} from '@/config/professionalLearning';
import {
  removeLearningRole,
  setLearningRole,
  watchLearningRoles,
} from '@/components/professionalLearning/data/learningRoles';
import {
  saveLearningTags,
  saveStaffPositions,
} from '@/components/professionalLearning/data/learningConfig';
import { useLearningConfig } from '@/components/professionalLearning/useLearningConfig';

const ROLE_OPTIONS = (['author', 'manager'] as const).map((value) => ({
  value,
  label: LEARNING_ROLE_LABELS[value],
}));

const errorLine = (text: string) => (
  <p role="alert" className="mt-2 text-sm font-medium text-brand-red-primary">
    {text}
  </p>
);

/** Who may build and run Professional Learning (PROFESSIONAL_LEARNING.md L17). */
const RolesSection: React.FC<{ adminEmail: string }> = ({ adminEmail }) => {
  const [entries, setEntries] = useState<LearningRoleEntry[] | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<LearningRole>('author');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      watchLearningRoles(setEntries, () => {
        setEntries([]);
        setError("The list couldn't load.");
      }),
    []
  );

  const add = async (raw: string) => {
    const clean = staffEmailOf(raw);
    if (!clean) {
      setError('Enter an orono.k12.mn.us email address.');
      return;
    }
    if (entries?.some((e) => e.email === clean)) {
      setError('That person is already on the list.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setLearningRole(clean, role, adminEmail);
      setEmail('');
    } catch (err) {
      logError('ProfessionalLearningAdmin add role', err);
      setError("That person couldn't be added.");
    } finally {
      setBusy(false);
    }
  };

  const change = async (target: string, next: LearningRole) => {
    setError(null);
    try {
      await setLearningRole(target, next, adminEmail);
    } catch (err) {
      logError('ProfessionalLearningAdmin change role', err);
      setError("That role couldn't be changed.");
    }
  };

  const remove = async (target: string) => {
    setError(null);
    try {
      await removeLearningRole(target);
    } catch (err) {
      logError('ProfessionalLearningAdmin remove role', err);
      setError("That person couldn't be removed.");
    }
  };

  return (
    <section className="mb-8">
      <SectionLabel as="h3">Authors and managers</SectionLabel>
      <p className="mb-3 text-sm text-slate-600">
        Authors build modules and see results for their own. Managers do this
        for every module.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add(email);
        }}
      >
        <StaffEmailInput
          orgId={OPERATOR_ORG_ID}
          value={email}
          onValueChange={setEmail}
          onPick={(picked) => void add(picked)}
          disabled={busy}
          aria-label="Staff email"
          placeholder="Search staff"
          wrapperClassName="relative min-w-0 flex-1 sm:max-w-sm"
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-blue-primary focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
          {...tourAttr('admin.learning.role-email')}
        />
        <Select
          value={role}
          onChange={setRole}
          options={ROLE_OPTIONS}
          aria-label="Role"
          className="w-36"
          anchor={tourAttr('admin.learning.role-new')}
        />
        <Button
          type="submit"
          textCase="sentence"
          disabled={busy || !email.trim()}
          isLoading={busy}
          {...tourAttr('admin.learning.role-add')}
        >
          Add
        </Button>
      </form>
      {error && errorLine(error)}
      {entries === null ? (
        <div className="flex justify-center py-6">
          <Spinner size="ml" tone="muted" label="Loading" />
        </div>
      ) : entries.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">
          No authors or managers yet.
        </p>
      ) : (
        <ul className="mt-3 max-w-xl divide-y divide-slate-200">
          {entries.map((e) => (
            <li key={e.email} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 truncate text-sm text-slate-900">
                {e.email}
              </span>
              <Select
                value={e.role}
                onChange={(next) => void change(e.email, next)}
                options={ROLE_OPTIONS}
                aria-label={`Role for ${e.email}`}
                className="w-36"
                anchor={tourFieldAttr('admin.learning.role', 'admin', e.email)}
              />
              <IconButton
                icon={<X className="h-4 w-4" />}
                label={`Remove ${e.email}`}
                variant="ghost"
                onClick={() => void remove(e.email)}
                {...tourFieldAttr(
                  'admin.learning.role-remove',
                  'admin',
                  e.email
                )}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/** The position list and who holds each one (PROFESSIONAL_LEARNING.md L18). */
const PositionsSection: React.FC = () => {
  const { showConfirm } = useDialog();
  const { config, error: loadFailed } = useLearningConfig(true);
  const { members, loading, bulkUpdateMembers } =
    useOrgMembers(OPERATOR_ORG_ID);
  const [name, setName] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const positions = useMemo(() => config?.positions ?? [], [config]);
  const holders = useMemo(() => {
    const byPosition = new Map<string, string[]>();
    for (const m of members) {
      if (!m.positionId) continue;
      byPosition.set(m.positionId, [
        ...(byPosition.get(m.positionId) ?? []),
        m.email,
      ]);
    }
    return byPosition;
  }, [members]);
  const memberEmails = useMemo(
    () => new Set(members.map((m) => m.email.toLowerCase())),
    [members]
  );
  const parsed = useMemo(
    () => (csv.trim() ? parsePositionsCsv(csv, positions) : null),
    [csv, positions]
  );
  const known = parsed?.rows.filter((r) => memberEmails.has(r.email)) ?? [];
  const unknown = parsed?.rows.filter((r) => !memberEmails.has(r.email)) ?? [];

  const save = async (
    next: StaffPosition[],
    what: string
  ): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await saveStaffPositions(next);
      return true;
    } catch (err) {
      logError(`ProfessionalLearningAdmin ${what}`, err);
      setError("The positions couldn't be saved.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const clean = name.trim();
    if (!clean) return;
    if (positionByName(positions, clean)) {
      setError('That position is already on the list.');
      return;
    }
    const id = newPositionId(
      clean,
      positions.map((p) => p.id)
    );
    if (await save([...positions, { id, name: clean }], 'add position')) {
      setName('');
    }
  };

  const rename = async (p: StaffPosition) => {
    const next = (drafts[p.id] ?? p.name).trim();
    if (!next || next === p.name) {
      setDrafts(({ [p.id]: _dropped, ...rest }) => rest);
      return;
    }
    const saved = await save(
      positions.map((q) => (q.id === p.id ? { ...q, name: next } : q)),
      'rename position'
    );
    if (saved) setDrafts(({ [p.id]: _dropped, ...rest }) => rest);
  };

  const remove = async (p: StaffPosition) => {
    const people = holders.get(p.id) ?? [];
    if (people.length > 0) {
      const ok = await showConfirm(
        `${people.length} ${people.length === 1 ? 'person has' : 'people have'} the ${p.name} position. They will have no position.`,
        {
          title: `Remove ${p.name}?`,
          confirmLabel: 'Remove',
          cancelLabel: 'Cancel',
          variant: 'danger',
        }
      );
      if (!ok) return;
    }
    const saved = await save(
      positions.filter((q) => q.id !== p.id),
      'remove position'
    );
    if (!saved || people.length === 0) return;
    try {
      await bulkUpdateMembers(people, { positionId: '' });
    } catch (err) {
      logError('ProfessionalLearningAdmin clear position', err);
      setError("Those people's positions couldn't be cleared.");
    }
  };

  const apply = async () => {
    if (known.length === 0) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const byPosition = new Map<string, string[]>();
    for (const r of known)
      byPosition.set(r.positionId, [
        ...(byPosition.get(r.positionId) ?? []),
        r.email,
      ]);
    try {
      for (const [positionId, ids] of byPosition)
        await bulkUpdateMembers(ids, { positionId });
      setDone(
        `${known.length} ${known.length === 1 ? 'person was' : 'people were'} updated.`
      );
      setCsv('');
    } catch (err) {
      logError('ProfessionalLearningAdmin apply positions', err);
      setError("The positions couldn't be set. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (loadFailed) return errorLine("The positions couldn't load.");
  if (!config)
    return (
      <div className="flex justify-center py-6">
        <Spinner size="ml" tone="muted" label="Loading" />
      </div>
    );

  return (
    <>
      <section className="mb-8">
        <SectionLabel as="h3">Positions</SectionLabel>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <TextField
            value={name}
            onChange={setName}
            label="New position"
            labelHidden
            placeholder="Para"
            maxLength={60}
            className="min-w-0 flex-1 sm:max-w-sm"
            anchor={tourAttr('admin.learning.position-name')}
          />
          <Button
            type="submit"
            textCase="sentence"
            disabled={busy || !name.trim() || positions.length >= MAX_POSITIONS}
            {...tourAttr('admin.learning.position-add')}
          >
            Add
          </Button>
        </form>
        {positions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No positions yet.</p>
        ) : (
          <ul className="mt-3 max-w-xl divide-y divide-slate-200">
            {positions.map((p) => {
              const count = holders.get(p.id)?.length ?? 0;
              return (
                <li key={p.id} className="flex items-center gap-2 py-2">
                  <TextField
                    value={drafts[p.id] ?? p.name}
                    onChange={(v) => setDrafts((d) => ({ ...d, [p.id]: v }))}
                    onBlur={() => void rename(p)}
                    label={`Name of ${p.name}`}
                    labelHidden
                    maxLength={60}
                    className="min-w-0 flex-1"
                    anchor={tourFieldAttr(
                      'admin.learning.position',
                      'admin',
                      p.id
                    )}
                  />
                  <span className="w-24 shrink-0 text-right text-sm text-slate-600">
                    {loading
                      ? ''
                      : `${count} ${count === 1 ? 'person' : 'people'}`}
                  </span>
                  <IconButton
                    icon={<X className="h-4 w-4" />}
                    label={`Remove ${p.name}`}
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void remove(p)}
                    {...tourFieldAttr(
                      'admin.learning.position-remove',
                      'admin',
                      p.id
                    )}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {positions.length > 0 && (
        <section className="mb-8">
          <SectionLabel as="h3">Set positions from a list</SectionLabel>
          <TextAreaField
            value={csv}
            onChange={(v) => {
              setCsv(v);
              setDone(null);
            }}
            label="One person per line: email, position"
            placeholder={'jdoe@orono.k12.mn.us, Para'}
            rows={6}
            className="max-w-xl"
            anchor={tourAttr('admin.learning.positions-csv')}
          />
          {parsed && (
            <div className="mt-2 max-w-xl text-sm text-slate-700">
              <p>
                {known.length} {known.length === 1 ? 'person' : 'people'} to
                update.
              </p>
              {parsed.skipped.length > 0 && (
                <div className="mt-1">
                  <p className="font-semibold">Lines skipped:</p>
                  <ul className="list-inside list-disc text-slate-600">
                    {parsed.skipped.map((s) => (
                      <li key={s.line}>
                        Line {s.line}: {s.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {unknown.length > 0 && (
                <div className="mt-1">
                  <p className="font-semibold">Not in SpartBoard yet:</p>
                  <ul className="list-inside list-disc text-slate-600">
                    {unknown.map((r) => (
                      <li key={r.email}>{r.email}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          <Button
            className="mt-3"
            textCase="sentence"
            disabled={busy || loading || known.length === 0}
            isLoading={busy}
            onClick={() => void apply()}
            {...tourAttr('admin.learning.positions-apply')}
          >
            Set positions
          </Button>
          {done && (
            <p role="status" className="mt-2 text-sm text-emerald-700">
              {done}
            </p>
          )}
        </section>
      )}
      {error && errorLine(error)}
    </>
  );
};

/** The one shared tag list authors pick module tags from (L10). */
const TagsSection: React.FC = () => {
  const { config, error: loadFailed } = useLearningConfig(true);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tags = config?.tags ?? [];

  const save = async (next: string[], what: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await saveLearningTags(next);
      return true;
    } catch (err) {
      logError(`ProfessionalLearningAdmin ${what}`, err);
      setError("The tags couldn't be saved.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setError('That tag is already on the list.');
      return;
    }
    if (await save([...tags, clean], 'add tag')) setName('');
  };

  return (
    <section>
      <SectionLabel>Tags</SectionLabel>
      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <TextField
          value={name}
          onChange={setName}
          label="New tag"
          labelHidden
          placeholder="Literacy"
          maxLength={60}
          className="min-w-0 flex-1 sm:max-w-sm"
          anchor={tourAttr('admin.learning.tag-name')}
        />
        <Button
          type="submit"
          textCase="sentence"
          disabled={busy || !config || !name.trim() || tags.length >= MAX_TAGS}
          {...tourAttr('admin.learning.tag-add')}
        >
          Add
        </Button>
      </form>
      {(error !== null || loadFailed) &&
        errorLine(error ?? "The tags couldn't load.")}
      {tags.length > 0 && (
        <ul className="mt-3 flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {tags.map((t) => (
            <li key={t} className="flex items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                {t}
              </span>
              <IconButton
                icon={<X className="h-4 w-4" />}
                label={`Remove ${t}`}
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void save(
                    tags.filter((x) => x !== t),
                    'remove tag'
                  )
                }
                {...tourFieldAttr('admin.learning.tag-remove', 'admin', t)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/** Admin Settings > Organization > Professional Learning. */
export const ProfessionalLearningAdminPanel: React.FC = () => {
  const { user } = useAuth();
  const adminEmail = user?.email?.toLowerCase() ?? '';
  return (
    <div className="pb-8">
      <RolesSection adminEmail={adminEmail} />
      <PositionsSection />
      <TagsSection />
    </div>
  );
};
