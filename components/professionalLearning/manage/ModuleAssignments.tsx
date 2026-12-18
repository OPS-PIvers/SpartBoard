import React, { useContext, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { AuthContext } from '@/context/AuthContextValue';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { FieldShell } from '@/components/common/FieldShell';
import { IconButton } from '@/components/common/IconButton';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';
import { StaffEmailInput } from '@/components/common/StaffEmailInput';
import { fieldClass } from '@/components/common/fieldStyles';
import { logError } from '@/utils/logError';
import type { LearningConfig } from '@/config/professionalLearning';
import type { LearningModule } from '@/config/professionalLearningModules';
import {
  dateText,
  dueAtFromDate,
  REPEAT_AFTER_YEARS,
  repeatText,
  type AssignmentRepeat,
  type LearningAssignment,
} from '@/config/professionalLearningDelivery';
import { Select } from '@/components/common/Select';
import { matchesSearch } from '@/config/professionalLearning';
import { ListFilterBar } from '../ListFilterBar';
import {
  addAssignment,
  removeAssignment,
  watchModuleAssignments,
} from '../data/learningDelivery';

const FULL_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PEOPLE = 200;

const toggleId = (list: string[], id: string, on: boolean) =>
  on ? [...list.filter((x) => x !== id), id] : list.filter((x) => x !== id);

interface Props {
  module: Pick<LearningModule, 'id' | 'ownerEmail' | 'title'>;
  /** A path is assigned the same way as a module (L20). */
  kind?: 'module' | 'path';
  config: LearningConfig;
  onClose: () => void;
}

/** Required assignments for one published module (L13): by position, building, or person, with an optional due date. */
export const ModuleAssignments: React.FC<Props> = ({
  module,
  kind = 'module',
  config,
  onClose,
}) => {
  const auth = useContext(AuthContext);
  const orgId = auth?.orgId ?? null;
  const buildings = useMemo(() => auth?.orgBuildings ?? [], [auth]);
  const [list, setList] = useState<LearningAssignment[] | null>(null);
  const [listSearch, setListSearch] = useState('');
  const [positionIds, setPositionIds] = useState<string[]>([]);
  const [buildingIds, setBuildingIds] = useState<string[]>([]);
  const [emails, setEmails] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [due, setDue] = useState('');
  const [repeat, setRepeat] = useState('none');
  const [reopens, setReopens] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      watchModuleAssignments(module, setList, (err) => {
        logError('ProfessionalLearning assignments', err);
        setList([]);
        setError("The assignments couldn't load.");
      }),
    [module]
  );

  const listed = useMemo(() => new Set(emails), [emails]);
  const addPerson = (raw: string) => {
    const email = raw.trim().toLowerCase();
    if (!FULL_EMAIL.test(email) || emails.length >= MAX_PEOPLE) return false;
    setEmails((prev) => (prev.includes(email) ? prev : [...prev, email]));
    return true;
  };

  // An email typed but not yet added with Enter or + still counts.
  const typed = draft.trim().toLowerCase();
  const people =
    typed && FULL_EMAIL.test(typed) && !emails.includes(typed)
      ? [...emails, typed]
      : emails;
  const nothing =
    positionIds.length === 0 && buildingIds.length === 0 && people.length === 0;

  const repeatRule = (): AssignmentRepeat | null => {
    if (repeat === 'yearly') {
      const [, m, d] = reopens.split('-').map(Number);
      return m && d ? { kind: 'yearly', month: m, day: d } : null;
    }
    const years = Number(repeat);
    return years ? { kind: 'after', months: years * 12 } : null;
  };

  const assign = async () => {
    if (typed && !FULL_EMAIL.test(typed)) {
      setError('Enter a full email address.');
      return;
    }
    if (people.length > MAX_PEOPLE) {
      setError(`${MAX_PEOPLE} people limit reached. Remove someone first.`);
      return;
    }
    if (nothing) {
      setError('Select positions, buildings or people first.');
      return;
    }
    if (repeat === 'yearly' && !reopens) {
      setError('Select the date it reopens each year.');
      return;
    }
    const rule = repeatRule();
    setBusy(true);
    setError(null);
    try {
      await addAssignment({
        moduleId: module.id,
        ownerEmail: module.ownerEmail,
        positionIds,
        buildingIds,
        emails: people,
        dueAt: dueAtFromDate(due),
        createdAt: Date.now(),
        ...(rule ? { repeat: rule } : {}),
      });
      setPositionIds([]);
      setBuildingIds([]);
      setEmails([]);
      setDraft('');
      setDue('');
      setRepeat('none');
      setReopens('');
    } catch (err) {
      logError('ProfessionalLearning assign', err, { moduleId: module.id });
      setError(
        kind === 'path'
          ? "The path couldn't be assigned. Try again."
          : "The module couldn't be assigned. Try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await removeAssignment(id);
    } catch (err) {
      logError('ProfessionalLearning remove assignment', err, { id });
      setError("The assignment couldn't be removed. Try again.");
    }
  };

  const positionName = (id: string) =>
    config.positions.find((p) => p.id === id)?.name ?? 'Removed position';
  const buildingName = (id: string) =>
    buildings.find((b) => b.id === id)?.name ?? 'Removed building';
  const summary = (a: LearningAssignment) =>
    [
      a.positionIds.map(positionName).join(', '),
      a.buildingIds.map(buildingName).join(', '),
      a.emails.join(', '),
      a.dueAt !== null ? `Due ${dateText(a.dueAt)}` : 'No due date',
      a.repeat ? repeatText(a.repeat) : '',
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Button
          variant="quiet"
          textCase="sentence"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onClose}
          {...tourAttr('learning.assign-back')}
        >
          {kind === 'path' ? 'Paths' : 'Modules'}
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-bold text-slate-900">
          Assign{' '}
          {module.title ||
            (kind === 'path' ? 'Untitled path' : 'Untitled module')}
        </h2>
      </div>

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <SectionLabel>New assignment</SectionLabel>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldShell label="Positions">
            <ChecklistSelect
              className="w-full"
              label="Positions"
              options={config.positions.map((p) => ({
                id: p.id,
                label: p.name,
              }))}
              selected={positionIds}
              onToggle={(id, on) =>
                setPositionIds((prev) => toggleId(prev, id, on))
              }
              emptyText={
                buildingIds.length > 0 ? 'All positions' : 'No positions'
              }
              anchor={tourAttr('learning.assign-positions')}
            />
          </FieldShell>
          <FieldShell label="Buildings">
            <ChecklistSelect
              className="w-full"
              label="Buildings"
              options={buildings.map((b) => ({ id: b.id, label: b.name }))}
              selected={buildingIds}
              onToggle={(id, on) =>
                setBuildingIds((prev) => toggleId(prev, id, on))
              }
              emptyText={
                positionIds.length > 0 ? 'All buildings' : 'No buildings'
              }
              anchor={tourAttr('learning.assign-buildings')}
            />
          </FieldShell>
        </div>
        <FieldShell label="People">
          <div className="flex flex-col gap-2">
            {emails.map((email) => (
              <div
                key={email}
                className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
                  {email}
                </span>
                <IconButton
                  icon={<Trash2 className="h-4 w-4" />}
                  label={`Remove ${email}`}
                  variant="danger-hover"
                  size="sm"
                  onClick={() =>
                    setEmails((prev) => prev.filter((e) => e !== email))
                  }
                  {...tourFieldAttr(
                    'learning.assign-person-remove',
                    'learning',
                    email
                  )}
                />
              </div>
            ))}
            <div className="flex gap-2">
              <StaffEmailInput
                wrapperClassName="relative min-w-0 flex-1"
                orgId={orgId}
                exclude={listed}
                value={draft}
                onValueChange={setDraft}
                onPick={(email) => {
                  if (addPerson(email)) setDraft('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && addPerson(draft)) setDraft('');
                }}
                placeholder="name@school.org"
                aria-label="Add a person by email"
                className={fieldClass()}
                {...tourAttr('learning.assign-person')}
              />
              <IconButton
                icon={<Plus className="h-4 w-4" />}
                label="Add person"
                variant="ghost"
                onClick={() => {
                  if (addPerson(draft)) setDraft('');
                }}
                {...tourAttr('learning.assign-person-add')}
              />
            </div>
          </div>
        </FieldShell>
        {kind === 'module' && (
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <FieldShell label="Repeat">
              <Select
                value={repeat}
                onChange={setRepeat}
                options={[
                  { value: 'none', label: 'Doesn’t repeat' },
                  { value: 'yearly', label: 'Every year on a date' },
                  ...REPEAT_AFTER_YEARS.map((y) => ({
                    value: String(y),
                    label: `${y} year${y === 1 ? '' : 's'} after finishing`,
                  })),
                ]}
                label="Repeat"
                labelHidden
                className="w-full"
                anchor={tourAttr('learning.assign-repeat')}
              />
            </FieldShell>
            {repeat === 'yearly' && (
              <FieldShell label="Reopens on">
                <input
                  type="date"
                  value={reopens}
                  onChange={(e) => setReopens(e.target.value)}
                  aria-label="Reopens on"
                  className={fieldClass()}
                  {...tourAttr('learning.assign-reopens')}
                />
              </FieldShell>
            )}
          </div>
        )}
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <FieldShell label="Due date">
            <input
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              aria-label="Due date"
              className={fieldClass()}
              {...tourAttr('learning.assign-due')}
            />
          </FieldShell>
          <div className="flex justify-end">
            <Button
              textCase="sentence"
              isLoading={busy}
              disabled={busy}
              onClick={() => void assign()}
              {...tourAttr('learning.assign-save')}
            >
              Assign
            </Button>
          </div>
        </div>
        {error && (
          <p
            role="alert"
            className="text-sm font-medium text-brand-red-primary"
          >
            {error}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionLabel>Assigned</SectionLabel>
        {list === null ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <p className="text-base font-semibold text-slate-900">
              Not assigned yet
            </p>
            <p className="text-sm text-slate-600">
              Select who needs this module, then select Assign.
            </p>
          </div>
        ) : (
          <>
            <ListFilterBar
              search={listSearch}
              onSearch={setListSearch}
              placeholder="Search assignments"
              anchor={tourAttr('learning.assign-search')}
              clearAnchor={tourAttr('learning.assign-search-clear')}
            />
            <ul className="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {list
                .filter((a) => matchesSearch(listSearch, summary(a)))
                .sort((a, b) => b.createdAt - a.createdAt)
                .map((a) => (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1 text-sm text-slate-700">
                      {summary(a)}
                    </span>
                    <IconButton
                      icon={<Trash2 className="h-4 w-4" />}
                      label="Remove assignment"
                      variant="danger-hover"
                      onClick={() => void remove(a.id)}
                      {...tourFieldAttr(
                        'learning.assign-remove',
                        'learning',
                        a.id
                      )}
                    />
                  </li>
                ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
};
