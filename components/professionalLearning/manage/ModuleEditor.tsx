import React, { useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { SectionLabel } from '@/components/common/SectionLabel';
import { DraftNumberField } from '@/components/admin/DraftNumberField';
import { FieldShell } from '@/components/common/FieldShell';
import { fieldClass } from '@/components/common/fieldStyles';
import { logError } from '@/utils/logError';
import type { LearningConfig } from '@/config/professionalLearning';
import {
  ACTIVITY_PART_KINDS,
  MAX_HOURS,
  MAX_PARTS,
  PART_KIND_LABELS,
  STAFF_PART_KINDS,
  moduleProblems,
  type LearningModule,
  type ModulePart,
  type PartKind,
} from '@/config/professionalLearningModules';
import { saveModule } from '../data/learningModules';
import { LearningFields, type FieldAnchors } from './LearningFields';
import { PartEditor } from './PartEditor';
import { PART_ICONS } from './partIcons';
import { usePartSessions } from './usePartSessions';

const MODULE_ANCHORS: FieldAnchors = {
  status: tourAttr('learning.module-status'),
  catalog: tourAttr('learning.module-catalog'),
  title: tourAttr('learning.module-title'),
  objective: tourAttr('learning.module-objective'),
  hours: tourAttr('learning.module-hours'),
  format: tourAttr('learning.module-format'),
  category: tourAttr('learning.module-category'),
  topics: tourAttr('learning.module-topics'),
  positions: tourAttr('learning.module-positions'),
  levels: tourAttr('learning.module-levels'),
  tags: tourAttr('learning.module-tags'),
};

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

      <LearningFields
        value={m}
        onChange={set}
        config={config}
        minHours={0.25}
        anchors={MODULE_ANCHORS}
        detailsExtra={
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
        }
      />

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
