import React from 'react';
import type { tourAttr } from '@/config/tourAnchors';
import { Checkbox } from '@/components/common/Checkbox';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { DraftNumberField } from '@/components/admin/DraftNumberField';
import { FieldShell } from '@/components/common/FieldShell';
import { fieldClass } from '@/components/common/fieldStyles';
import type { LearningConfig } from '@/config/professionalLearning';
import {
  BUILDING_LEVELS,
  MANDATORY_TOPICS,
  MAX_HOURS,
  MAX_TEXT,
  MAX_TITLE,
  MODULE_FORMATS,
  PELSB_CATEGORIES,
  toggle,
  type LearningModule,
} from '@/config/professionalLearningModules';

const TOPIC_IDS = MANDATORY_TOPICS.map((t) => t.id);
const LEVEL_IDS = BUILDING_LEVELS.map((b) => b.id);

/** The fields a module and a path share (L10, L11, L13). */
export type SharedFields = Pick<
  LearningModule,
  | 'status'
  | 'catalog'
  | 'title'
  | 'objective'
  | 'hours'
  | 'format'
  | 'category'
  | 'topics'
  | 'positionIds'
  | 'buildingLevels'
  | 'tags'
>;

export type FieldAnchors = Record<
  | 'status'
  | 'catalog'
  | 'title'
  | 'objective'
  | 'hours'
  | 'format'
  | 'category'
  | 'topics'
  | 'positions'
  | 'levels'
  | 'tags',
  ReturnType<typeof tourAttr>
>;

interface Props {
  value: SharedFields;
  onChange: (patch: Partial<SharedFields>) => void;
  config: LearningConfig;
  anchors: FieldAnchors;
  /** The lowest hours allowed; a path may carry none. */
  minHours: number;
  /** A field shown after Hours in the Details row, such as a module's minimum time. */
  detailsExtra?: React.ReactNode;
}

/** Publishing, Details, Relicensure and Audience sections for a module or a path. */
export const LearningFields: React.FC<Props> = ({
  value: m,
  onChange: set,
  config,
  anchors,
  minHours,
  detailsExtra,
}) => {
  const tagOptions = config.tags.map((t) => ({ id: t, label: t }));
  return (
    <>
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
              anchor={anchors.status}
            />
          </FieldShell>
          <Checkbox
            checked={m.catalog}
            onChange={(catalog) => set({ catalog })}
            label="Show in the Catalog"
            className="py-2"
            anchor={anchors.catalog}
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
          anchor={anchors.title}
        />
        <TextAreaField
          value={m.objective}
          onChange={(objective) => set({ objective })}
          label="Objective"
          rows={3}
          maxLength={MAX_TEXT}
          anchor={anchors.objective}
        />
        <div
          className={`grid gap-4 ${detailsExtra ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
        >
          <FieldShell label="Hours">
            <DraftNumberField
              value={m.hours}
              min={minHours}
              max={MAX_HOURS}
              step={0.25}
              aria-label="Hours"
              className={fieldClass()}
              normalize={(v) =>
                Math.min(MAX_HOURS, Math.max(0, Math.round(v * 4) / 4))
              }
              onCommit={(hours) => set({ hours })}
              {...anchors.hours}
            />
          </FieldShell>
          {detailsExtra}
          <FieldShell label="Format">
            <Select
              value={m.format}
              onChange={(format) => set({ format })}
              options={MODULE_FORMATS.map((f) => ({
                value: f.id,
                label: f.label,
              }))}
              aria-label="Format"
              anchor={anchors.format}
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
              anchor={anchors.category}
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
                set({ topics: toggle(m.topics, TOPIC_IDS, id, on) })
              }
              emptyText="None"
              anchor={anchors.topics}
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
              anchor={anchors.positions}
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
              anchor={anchors.levels}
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
            anchor={anchors.tags}
          />
        </FieldShell>
      </section>
    </>
  );
};
