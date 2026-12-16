import React from 'react';
import type { FieldProps } from '../FieldProps';
import type { RosterPickerField as RosterPickerFieldSchema } from '@/components/settings/schema/types';
import { useDashboard } from '@/context/useDashboard';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';
import { resolveLabel } from '../resolveLabel';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { Select } from '@/components/common/Select';

type RosterMode = 'class' | 'custom';
const MODES: ReadonlyArray<RosterMode> = ['class', 'custom'];

// Auto/Custom roster-mode switch plus this widget's class picker.
export const RosterPicker: React.FC<
  FieldProps<RosterPickerFieldSchema<string>>
> = ({
  value,
  onChange,
  id,
  describedBy,
  labelId,
  disabled,
  ctx,
  field,
  tourKey,
}) => {
  const { rosters } = useDashboard();
  const widgetRoster = useWidgetRoster({
    ...ctx.widget,
    config: ctx.config,
  });
  const classOnly = field.classOnlyWhen?.(ctx) === true;
  const mode: RosterMode =
    value === 'custom' && !classOnly ? 'custom' : 'class';
  const t = (leaf: string) => resolveLabel(ctx.t, ctx.widget.type, leaf);
  const labels: Record<RosterMode, string> = {
    class: t('rosterAuto'),
    custom: t('rosterCustom'),
  };

  return (
    <div
      id={id}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className="flex flex-col gap-1.5"
    >
      {!classOnly && (
        <div
          role="radiogroup"
          aria-labelledby={labelId}
          onKeyDown={(e) => handleRadioGroupKeyDown(e, MODES, onChange)}
          className="flex gap-1 bg-slate-100 rounded-lg p-1"
        >
          {MODES.map((option) => {
            const selected = mode === option;
            return (
              <button
                key={option}
                {...tourFieldAttr(
                  'settings.roster-mode',
                  ctx.widget.type,
                  `${tourKey ?? field.key}.${option}`
                )}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                disabled={disabled}
                onClick={() => onChange(option)}
                className={`flex-1 text-xs px-2 py-1.5 rounded-md transition-colors cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-offset-1 focus:ring-brand-blue-primary disabled:opacity-50 disabled:cursor-not-allowed ${
                  selected
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {labels[option]}
              </button>
            );
          })}
        </div>
      )}
      {mode === 'class' && (
        <Select // no-tour-anchor: covered by the settings.field row anchor
          aria-label="Class"
          value={widgetRoster.rosterId ?? ''}
          disabled={disabled || rosters.length === 0}
          onChange={(next) => {
            if (!next) return;
            // Class-only pickers drop an older typed list once a class is picked.
            widgetRoster.selectRoster(
              next,
              classOnly && value === 'custom'
                ? { rosterMode: 'class', names: '' }
                : {}
            );
          }}
          size="sm"
        >
          <option value="" disabled>
            Select class
          </option>
          {rosters.map((roster) => (
            <option key={roster.id} value={roster.id}>
              {`${roster.name} (${roster.studentCount})`}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
};
