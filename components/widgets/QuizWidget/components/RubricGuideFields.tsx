// Scoring-guide row fields and the Levels / Scoring guide switch, shared by the rubric builder and the rubric table.
import { NumberField, TextAreaField } from '@/components/common/TextField';
import React from 'react';
import { Trash2 } from 'lucide-react';
import type { RubricCriterion } from '@/types';
import {
  GUIDE_MAX_POINTS,
  guideLevels,
  guideRowMax,
} from '@/utils/rubricGuide';
import { SectionLabel } from '@/components/common/SectionLabel';

import { AddLink } from '@/components/common/AddLink';
type AnchorAttrs = Record<string, string>;

export type GuideFieldAnchor = (
  field: 'guidelines' | 'example' | 'example-add' | 'example-remove' | 'points',
  key: string
) => AnchorAttrs;

const autoGrow = (el: HTMLTextAreaElement | null) => {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
};

export const GuideRowFields: React.FC<{
  criterion: RubricCriterion;
  index: number;
  onPatch: (patch: Partial<RubricCriterion>) => void;
  anchor: GuideFieldAnchor;
}> = ({ criterion: c, index, onPatch, anchor }) => {
  const examples = c.guide?.examples ?? [];
  const part = String(index + 1);
  const setExamples = (next: string[]) =>
    onPatch({ guide: { ...c.guide, examples: next } });
  return (
    <div className="space-y-2">
      <TextAreaField
        rows={2}
        inputRef={autoGrow}
        value={c.description ?? ''}
        onChange={(v) => onPatch({ description: v || undefined })}
        onChangeEvent={(e) => autoGrow(e.target)}
        placeholder="Scoring guidelines"
        aria-label={`Part ${part} scoring guidelines`}
        anchor={anchor('guidelines', part)}
        className="overflow-hidden min-h-[60px]"
      />
      <div className="space-y-1.5">
        <SectionLabel
          as="p"
          size="xs"
          tracking="wider"
          tone="secondary"
          space="xs"
        >
          Example responses
        </SectionLabel>
        {examples.map((example, ei) => (
          <React.Fragment key={ei}>
            {ei > 0 && (
              <SectionLabel
                as="p"
                size="micro"
                tracking="wider"
                space="none"
                className="text-center"
              >
                or
              </SectionLabel>
            )}
            <div className="flex items-start gap-2">
              <TextAreaField
                rows={1}
                inputRef={autoGrow}
                value={example}
                onChange={(v) =>
                  setExamples(examples.map((x, xi) => (xi === ei ? v : x)))
                }
                onChangeEvent={(e) => autoGrow(e.target)}
                placeholder="A response that earns the point"
                aria-label={`Part ${part} example ${ei + 1}`}
                anchor={anchor('example', `${part}-${ei + 1}`)}
                className="overflow-hidden min-h-[38px] italic"
              />
              <button
                onClick={() =>
                  setExamples(examples.filter((_, xi) => xi !== ei))
                }
                aria-label={`Remove part ${part} example ${ei + 1}`}
                {...anchor('example-remove', `${part}-${ei + 1}`)}
                className="p-1 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-50 transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </React.Fragment>
        ))}
        <AddLink
          onClick={() => setExamples([...examples, ''])}
          anchor={anchor('example-add', part)}
          tone="brand"
          block
        >
          Add example
        </AddLink>
      </div>
      <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
        Points
        <NumberField
          min={1}
          max={GUIDE_MAX_POINTS}
          value={guideRowMax(c)}
          normalize={(n) => Math.max(1, Math.round(n))}
          onChange={(n) => onPatch({ levels: guideLevels(n, c.levels) })}
          aria-label={`Part ${part} points`}
          anchor={anchor('points', part)}
          className="w-20"
        />
      </label>
    </div>
  );
};

export const RubricTemplateSwitch: React.FC<{
  guide: boolean;
  onSwitch: (toGuide: boolean) => void;
  anchor: AnchorAttrs;
}> = ({ guide, onSwitch, anchor }) => (
  <div
    role="radiogroup"
    aria-label="Rubric type"
    {...anchor}
    className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5"
  >
    {[
      { value: false, label: 'Levels' },
      { value: true, label: 'Scoring guide' },
    ].map((opt) => (
      // no-tour-anchor: one option of the Levels / Scoring guide switch, rendered from a list
      <button
        key={opt.label}
        type="button"
        role="radio"
        aria-checked={guide === opt.value}
        onClick={() => onSwitch(opt.value)}
        className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
          guide === opt.value
            ? 'bg-brand-blue-primary text-white'
            : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        {opt.label}
      </button>
    ))}
  </div>
);
