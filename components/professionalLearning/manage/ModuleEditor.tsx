import React, { useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { DraftNumberField } from '@/components/admin/DraftNumberField';
import { FieldShell } from '@/components/common/FieldShell';
import { fieldClass } from '@/components/common/fieldStyles';
import { logError } from '@/utils/logError';
import type { LearningConfig } from '@/config/professionalLearning';
import {
  ACTIVITY_PART_KINDS,
  BUILDING_LEVELS,
  MANDATORY_TOPICS,
  MAX_HOURS,
  MAX_PARTS,
  MAX_TEXT,
  MAX_TITLE,
  MODULE_FORMATS,
  PART_KIND_LABELS,
  PELSB_CATEGORIES,
  STAFF_PART_KINDS,
  moduleProblems,
  type LearningModule,
  type ModulePart,
  type PartKind,
} from '@/config/professionalLearningModules';
import { saveModule } from '../data/learningModules';
import { PartEditor } from './PartEditor';
import { PART_ICONS } from './partIcons';
import { usePartSessions } from './usePartSessions';

/** Adds or drops one of the allowed ids; anything else leaves the list as it is. */
const toggle = <T extends string>(
  list: readonly T[],
  allowed: readonly T[],
  id: string,
  on: boolean
): T[] => {
  const known = allowed.find((a) => a === id);
  const rest = list.filter((x) => x !== known);
  return known && on ? [...rest, known] : rest;
};

const TOPIC_IDS = MANDATORY_TOPICS.map((t) => t.id);
const LEVEL_IDS = BUILDING_LEVELS.map((b) => b.id);

const newPartId = () => crypto.randomUUID().slice(0, 8);

interface Props {
  initial: LearningModule;
  isNew: boolean;
  config: LearningConfig;
  onClose: () => void;
}

/** Builds one module: its fields (L10, L11) and its ordered Parts (L7, L8). */
export const ModuleEditor: React.FC<Props> = ({
  initial,
  isNew,
  config,
  onClose,
}) => {
  const [m, setM] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  // After a save, a retry bumps the version even for a module that started new.
  const [savedOnce, setSavedOnce] = useState(false);
  const publishSessions = usePartSessions();
  const problems = moduleProblems(m);
  const set = (patch: Partial<LearningModule>) =>
    setM((prev) => ({ ...prev, ...patch }));
  const setParts = (fn: (parts: ModulePart[]) => ModulePart[]) =>
    setM((prev) => ({ ...prev, parts: fn(prev.parts) }));

  const addPart = (kind: PartKind) =>
    setParts((parts) => [
      ...parts,
      { id: newPartId(), kind, title: '', requirement: { kind: 'none' } },
    ]);

  const save = async () => {
    setTried(true);
    if (problems.length > 0) return;
    setSaving(true);
    setError(null);
    const saved = {
      ...m,
      version: isNew && !savedOnce ? 1 : m.version + 1,
      updatedAt: Date.now(),
    };
    try {
      await saveModule(saved);
    } catch (err) {
      logError('ProfessionalLearning save module', err, { moduleId: m.id });
      setError("The module couldn't be saved. Try again.");
      setSaving(false);
      return;
    }
    try {
      await publishSessions(saved);
      onClose();
    } catch (err) {
      logError('ProfessionalLearning publish activities', err, {
        moduleId: m.id,
      });
      // The doc is saved now, so the next Save must not reuse the old version.
      setM(saved);
      setSavedOnce(true);
      setError(
        err instanceof Error && err.message === 'activity-missing'
          ? 'The module was saved. One of its activities isn’t in your Library.'
          : 'The module was saved. Staff can’t open its activities yet. Save again.'
      );
      setSaving(false);
    }
  };

  const partMenu = (kinds: readonly PartKind[]) =>
    kinds.map((kind) => ({
      id: kind,
      label: PART_KIND_LABELS[kind],
      icon: PART_ICONS[kind],
      onClick: () => addPart(kind),
    }));

  const tagOptions = config.tags.map((t) => ({ id: t, label: t }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Button
          variant="quiet"
          textCase="sentence"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onClose}
          {...tourAttr('learning.module-back')}
        >
          Modules
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-bold text-slate-900">
          {m.title || (isNew ? 'New module' : 'Untitled module')}
        </h2>
        <Button
          textCase="sentence"
          isLoading={saving}
          disabled={saving}
          onClick={() => void save()}
          {...tourAttr('learning.module-save')}
        >
          Save
        </Button>
      </div>

      {tried && problems.length > 0 && (
        <ul
          role="alert"
          className="flex flex-col gap-1 rounded-xl border border-brand-red-primary/30 bg-red-50 px-4 py-3 text-sm text-brand-red-primary"
        >
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {error}
        </p>
      )}

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <SectionLabel>Publishing</SectionLabel>
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <FieldShell label="Status">
            <Select
              value={m.status}
              onChange={(status) => set({ status })}
              options={[
                { value: 'draft' as const, label: 'Draft' },
                { value: 'published' as const, label: 'Published' },
              ]}
              aria-label="Status"
              anchor={tourAttr('learning.module-status')}
            />
          </FieldShell>
          <Checkbox
            checked={m.catalog}
            onChange={(catalog) => set({ catalog })}
            label="Show in the Catalog"
            className="py-2"
            anchor={tourAttr('learning.module-catalog')}
          />
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <SectionLabel>Details</SectionLabel>
        <TextField
          value={m.title}
          onChange={(title) => set({ title })}
          label="Title"
          maxLength={MAX_TITLE}
          anchor={tourAttr('learning.module-title')}
        />
        <TextAreaField
          value={m.objective}
          onChange={(objective) => set({ objective })}
          label="Objective"
          rows={3}
          maxLength={MAX_TEXT}
          anchor={tourAttr('learning.module-objective')}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <FieldShell label="Hours">
            <DraftNumberField
              value={m.hours}
              min={0.25}
              max={MAX_HOURS}
              step={0.25}
              aria-label="Hours"
              className={fieldClass()}
              normalize={(v) =>
                Math.min(MAX_HOURS, Math.max(0, Math.round(v * 4) / 4))
              }
              onCommit={(hours) => set({ hours })}
              {...tourAttr('learning.module-hours')}
            />
          </FieldShell>
          <FieldShell label="Minimum time (minutes)">
            <DraftNumberField
              value={m.minMinutes}
              min={0}
              max={MAX_HOURS * 60}
              step={5}
              aria-label="Minimum time in minutes"
              className={fieldClass()}
              normalize={(v) =>
                Math.min(MAX_HOURS * 60, Math.max(0, Math.round(v)))
              }
              onCommit={(minMinutes) => set({ minMinutes })}
              {...tourAttr('learning.module-min-minutes')}
            />
          </FieldShell>
          <FieldShell label="Format">
            <Select
              value={m.format}
              onChange={(format) => set({ format })}
              options={MODULE_FORMATS.map((f) => ({
                value: f.id,
                label: f.label,
              }))}
              aria-label="Format"
              anchor={tourAttr('learning.module-format')}
            />
          </FieldShell>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <SectionLabel>Relicensure</SectionLabel>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldShell label="Category">
            <Select
              value={m.category}
              onChange={(category) => set({ category })}
              options={[
                { value: '' as const, label: 'No category' },
                ...PELSB_CATEGORIES.map((c) => ({
                  value: c.id,
                  label: `${c.id} · ${c.label}`,
                })),
              ]}
              aria-label="Category"
              anchor={tourAttr('learning.module-category')}
            />
          </FieldShell>
          <FieldShell label="Mandatory topics">
            <ChecklistSelect
              className="w-full"
              label="Mandatory topics"
              options={MANDATORY_TOPICS.map((t) => ({
                id: t.id,
                label: t.label,
              }))}
              selected={m.topics}
              onToggle={(id, on) =>
                set({
                  topics: toggle(m.topics, TOPIC_IDS, id, on),
                })
              }
              emptyText="None"
              anchor={tourAttr('learning.module-topics')}
            />
          </FieldShell>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <SectionLabel>Audience</SectionLabel>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldShell label="Positions">
            <ChecklistSelect
              className="w-full"
              label="Positions"
              options={config.positions.map((p) => ({
                id: p.id,
                label: p.name,
              }))}
              selected={m.positionIds}
              onToggle={(id, on) =>
                set({
                  positionIds: toggle(
                    m.positionIds,
                    config.positions.map((p) => p.id),
                    id,
                    on
                  ),
                })
              }
              emptyText="All positions"
              anchor={tourAttr('learning.module-positions')}
            />
          </FieldShell>
          <FieldShell label="Building levels">
            <ChecklistSelect
              className="w-full"
              label="Building levels"
              options={BUILDING_LEVELS.map((b) => ({
                id: b.id,
                label: b.label,
              }))}
              selected={m.buildingLevels}
              onToggle={(id, on) =>
                set({
                  buildingLevels: toggle(m.buildingLevels, LEVEL_IDS, id, on),
                })
              }
              emptyText="All levels"
              anchor={tourAttr('learning.module-levels')}
            />
          </FieldShell>
        </div>
        <FieldShell label="Tags">
          <ChecklistSelect
            className="w-full"
            label="Tags"
            options={tagOptions}
            selected={m.tags.filter((t) => config.tags.includes(t))}
            onToggle={(id, on) =>
              set({ tags: toggle(m.tags, config.tags, id, on) })
            }
            emptyText={config.tags.length > 0 ? 'None' : 'No tags yet'}
            searchFrom={10}
            anchor={tourAttr('learning.module-tags')}
          />
        </FieldShell>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <SectionLabel className="flex-1">Parts</SectionLabel>
          {m.parts.length < MAX_PARTS && (
            <OverflowMenu
              ariaLabel="Add part"
              placement="bottom-end"
              triggerAnchor={tourAttr('learning.part-add')}
              triggerContent={
                <span className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold">
                  <Plus className="h-4 w-4" aria-hidden />
                  Add part
                </span>
              }
              items={[
                ...partMenu(ACTIVITY_PART_KINDS),
                ...partMenu(STAFF_PART_KINDS),
              ]}
            />
          )}
        </div>
        {m.parts.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <p className="text-base font-semibold text-slate-900">
              No parts yet
            </p>
            <p className="text-sm text-slate-600">
              Select Add part to build the module.
            </p>
          </div>
        ) : (
          <ol className="flex flex-col gap-3">
            {m.parts.map((part, i) => (
              <PartEditor
                key={part.id}
                part={part}
                index={i}
                count={m.parts.length}
                onChange={(next) =>
                  setParts((parts) =>
                    parts.map((p) => (p.id === next.id ? next : p))
                  )
                }
                onMove={(to) =>
                  setParts((parts) => {
                    const next = [...parts];
                    const [moved] = next.splice(i, 1);
                    next.splice(to, 0, moved);
                    return next;
                  })
                }
                onRemove={() =>
                  setParts((parts) => parts.filter((p) => p.id !== part.id))
                }
              />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
};
