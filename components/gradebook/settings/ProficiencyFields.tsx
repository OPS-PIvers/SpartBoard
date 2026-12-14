import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  DEFAULT_PROFICIENCY_SCALE,
  parseScale,
  storedScale,
  type GradebookScaleChoice,
  type ProficiencyMethod,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';
import type { GradebookScaleOption } from '@/hooks/useGradebookSettings';
import { ScaleLevelsEditor } from './ScaleLevelsEditor';
import { PROFICIENCY_METHODS } from './proficiencyMethods';
import { Select } from '@/components/common/Select';

export interface ProficiencyValue {
  scale: GradebookScaleChoice;
  method: ProficiencyMethod;
}

interface ProficiencyFieldsProps {
  value: ProficiencyValue;
  readOnly: boolean;
  scaleOptions: GradebookScaleOption[];
  onChange: (patch: Partial<ProficiencyValue>, label: string) => void;
  anchors: { scale: TourAnchorAttrs; method: TourAnchorAttrs };
  idPrefix: string;
  /** Lets one shared scale's cutoffs be edited in place (the PLC's own scale in its Gradebook section). */
  sharedScaleEdit?: {
    value: string;
    onCommit: (scale: ProficiencyScale) => void;
  };
}

const LABEL = 'min-w-[130px] text-[13px] font-medium text-slate-600';

/** Scale, level editor and Combine evidence; shared by Gradebook settings and the Analysis Course setting. */
export const ProficiencyFields: React.FC<ProficiencyFieldsProps> = ({
  value,
  readOnly: ro,
  scaleOptions,
  onChange,
  anchors,
  idPrefix,
  sharedScaleEdit,
}) => {
  const choice = value.scale;
  const scaleValue =
    choice.source === 'plc' ? `plc:${choice.plcId}` : choice.source;
  const knownScale = scaleOptions.some((o) => o.value === scaleValue);
  const shownScale: ProficiencyScale =
    choice.source === 'custom'
      ? (parseScale(choice.scale) ?? DEFAULT_PROFICIENCY_SCALE)
      : (scaleOptions.find((o) => o.value === scaleValue)?.scale ??
        DEFAULT_PROFICIENCY_SCALE);
  const scaleEditable = !ro && choice.source === 'custom';
  const sharedEditable = !ro && sharedScaleEdit?.value === scaleValue;
  const setCustom = (scale: ProficiencyScale, label: string) =>
    onChange({ scale: { source: 'custom', scale: storedScale(scale) } }, label);
  const setCutoffs = (scale: ProficiencyScale, label: string) =>
    sharedEditable ? sharedScaleEdit?.onCommit(scale) : setCustom(scale, label);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`${idPrefix}-scale`} className={LABEL}>
          Scale
        </label>
        <Select
          id={`${idPrefix}-scale`}
          className="flex-1 min-w-40 max-w-[320px]"
          anchor={anchors.scale}
          value={scaleValue}
          disabled={ro}
          onChange={(next) => {
            const v = next;
            if (v === 'custom') setCustom(shownScale, 'Scale');
            else if (v.startsWith('plc:'))
              onChange(
                { scale: { source: 'plc', plcId: v.slice(4) } },
                'Scale'
              );
            else onChange({ scale: { source: 'district' } }, 'Scale');
          }}
        >
          {!knownScale && <option value={scaleValue}>PLC scale</option>}
          {scaleOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>
      <ScaleLevelsEditor
        scale={shownScale}
        editable={scaleEditable}
        cutoffEditable={(i) =>
          scaleEditable ||
          (sharedEditable && i < Math.min(2, shownScale.levels.length - 1))
        }
        onCommit={(next, label, kind) =>
          kind === 'cutoff' ? setCutoffs(next, label) : setCustom(next, label)
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`${idPrefix}-method`} className={LABEL}>
          Combine evidence
        </label>
        <Select
          id={`${idPrefix}-method`}
          className="flex-1 min-w-40 max-w-[320px]"
          anchor={anchors.method}
          value={value.method}
          disabled={ro}
          onChange={(next) => onChange({ method: next }, 'Combine evidence')}
        >
          {PROFICIENCY_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      </div>
    </>
  );
};
