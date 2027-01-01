import React from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';
import { Select } from '@/components/common/Select';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { DraftNumberField } from '@/components/admin/DraftNumberField';
import { fieldClass } from '@/components/common/fieldStyles';
import {
  ATTEMPT_CHOICES,
  isActivityKind,
  MAX_TEXT,
  MAX_TITLE,
  PART_KIND_LABELS,
  REQUIREMENT_OPTIONS,
  WAIT_HOUR_CHOICES,
  type ModulePart,
  type PartRequirement,
} from '@/config/professionalLearningModules';
import { LibraryItemSelect } from './LibraryItemSelect';
import { PART_ICONS } from './partIcons';
import { StatementsEditor } from './StatementsEditor';

type RequirementKind = PartRequirement['kind'];
const REQUIREMENT_LABELS: Record<RequirementKind, string> = {
  none: 'No requirement',
  view: 'Must view',
  submit: 'Must submit',
  score: 'Must score at least',
};

const DEFAULT_MIN_PERCENT = 80;

interface Props {
  part: ModulePart;
  index: number;
  count: number;
  onChange: (part: ModulePart) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}

export const PartEditor: React.FC<Props> = ({
  part,
  index,
  count,
  onChange,
  onMove,
  onRemove,
}) => {
  const n = index + 1;
  const key = String(n);
  const Icon = PART_ICONS[part.kind];
  const allowed = REQUIREMENT_OPTIONS[part.kind];
  const requirementKinds = (
    ['none', 'view', 'submit', 'score'] as const
  ).filter((k) => k === 'none' || allowed[k]);
  const set = (patch: Partial<ModulePart>) => onChange({ ...part, ...patch });
  const setLimits = (patch: { maxAttempts?: number; waitHours?: number }) => {
    if (part.requirement.kind !== 'score') return;
    const next = { ...part.requirement, ...patch };
    set({
      requirement: {
        kind: 'score',
        minPercent: next.minPercent,
        ...(next.maxAttempts ? { maxAttempts: next.maxAttempts } : {}),
        ...(next.waitHours ? { waitHours: next.waitHours } : {}),
      },
    });
  };
  const setRequirement = (kind: RequirementKind) =>
    set({
      requirement:
        kind === 'score' ? { kind, minPercent: DEFAULT_MIN_PERCENT } : { kind },
    });

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
          Part {n} · {PART_KIND_LABELS[part.kind]}
        </p>
        <IconButton
          icon={<ArrowUp className="h-4 w-4" />}
          label={`Move Part ${n} up`}
          variant="ghost"
          disabled={index === 0}
          onClick={() => onMove(index - 1)}
          {...tourFieldAttr('learning.part-up', 'learning', key)}
        />
        <IconButton
          icon={<ArrowDown className="h-4 w-4" />}
          label={`Move Part ${n} down`}
          variant="ghost"
          disabled={index === count - 1}
          onClick={() => onMove(index + 1)}
          {...tourFieldAttr('learning.part-down', 'learning', key)}
        />
        <IconButton
          icon={<X className="h-4 w-4" />}
          label={`Remove Part ${n}`}
          variant="danger-hover"
          onClick={onRemove}
          {...tourFieldAttr('learning.part-remove', 'learning', key)}
        />
      </div>

      {isActivityKind(part.kind) && (
        <LibraryItemSelect
          kind={part.kind}
          partId={key}
          value={part.itemId ?? ''}
          onChange={(item) =>
            set({ itemId: item.id, title: part.title || item.title })
          }
        />
      )}

      <TextField
        value={part.title}
        onChange={(title) => set({ title })}
        label="Title"
        maxLength={MAX_TITLE}
        anchor={tourFieldAttr('learning.part-title', 'learning', key)}
      />

      {part.kind === 'link' && (
        <TextField
          type="url"
          value={part.url ?? ''}
          onChange={(url) => set({ url })}
          label="Link"
          placeholder="https://"
          anchor={tourFieldAttr('learning.part-url', 'learning', key)}
        />
      )}

      {(part.kind === 'reflection' ||
        part.kind === 'upload' ||
        part.kind === 'event') && (
        <TextAreaField
          value={part.prompt ?? ''}
          onChange={(prompt) => set({ prompt })}
          label={part.kind === 'event' ? 'When and where' : 'Prompt'}
          rows={3}
          maxLength={MAX_TEXT}
          anchor={tourFieldAttr('learning.part-prompt', 'learning', key)}
        />
      )}

      {part.kind === 'feedback' && (
        <StatementsEditor
          partKey={key}
          statements={part.statements ?? []}
          onChange={(statements) => set({ statements })}
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={part.requirement.kind}
          onChange={setRequirement}
          options={requirementKinds.map((value) => ({
            value,
            label:
              part.kind === 'event' && value === 'submit'
                ? 'Must attend'
                : REQUIREMENT_LABELS[value],
          }))}
          aria-label={`Requirement for Part ${n}`}
          className="w-56"
          anchor={tourFieldAttr('learning.part-requirement', 'learning', key)}
        />
        {part.requirement.kind === 'score' && (
          <label className="flex items-center gap-1.5 text-sm text-slate-700">
            <DraftNumberField
              value={part.requirement.minPercent}
              min={1}
              max={100}
              step={1}
              aria-label={`Lowest passing score for Part ${n}`}
              className={`${fieldClass({ fullWidth: false })} w-20`}
              normalize={(v) => Math.min(100, Math.max(1, Math.round(v)))}
              onCommit={(minPercent) => {
                if (part.requirement.kind === 'score') {
                  set({ requirement: { ...part.requirement, minPercent } });
                }
              }}
              {...tourFieldAttr('learning.part-min-score', 'learning', key)}
            />
            %
          </label>
        )}
        {part.requirement.kind === 'score' && (
          <>
            <Select
              value={String(part.requirement.maxAttempts ?? 0)}
              onChange={(v) => setLimits({ maxAttempts: Number(v) })}
              options={ATTEMPT_CHOICES.map((c) => ({
                value: String(c),
                label:
                  c === 0
                    ? 'Unlimited attempts'
                    : `${c} attempt${c === 1 ? '' : 's'}`,
              }))}
              aria-label={`Attempts for Part ${n}`}
              className="w-44"
              anchor={tourFieldAttr('learning.part-attempts', 'learning', key)}
            />
            <Select
              value={String(part.requirement.waitHours ?? 0)}
              onChange={(v) => setLimits({ waitHours: Number(v) })}
              options={WAIT_HOUR_CHOICES.map((c) => ({
                value: String(c),
                label:
                  c === 0
                    ? 'No wait after a missed score'
                    : `Wait ${c} hour${c === 1 ? '' : 's'} after a missed score`,
              }))}
              aria-label={`Wait after a missed score for Part ${n}`}
              className="w-72"
              anchor={tourFieldAttr('learning.part-wait', 'learning', key)}
            />
          </>
        )}
      </div>
    </li>
  );
};
