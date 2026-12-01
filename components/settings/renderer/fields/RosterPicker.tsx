import React from 'react';
import type { FieldProps } from '../FieldProps';
import type { RosterPickerField as RosterPickerFieldSchema } from '@/components/settings/schema/types';
import { useDashboard } from '@/context/useDashboard';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';
import { resolveLabel } from '../resolveLabel';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';

type RosterMode = 'class' | 'custom';
const MODES: ReadonlyArray<RosterMode> = ['class', 'custom'];

// Auto/Custom roster-mode switch plus the active class name and size.
export const RosterPicker: React.FC<
  FieldProps<RosterPickerFieldSchema<string>>
> = ({ value, onChange, id, describedBy, labelId, disabled, ctx }) => {
  const { rosters } = useDashboard();
  const widgetRoster = useWidgetRoster({
    ...ctx.widget,
    config: ctx.config,
  });
  const activeRoster = widgetRoster.roster ?? undefined;
  const mode: RosterMode = value === 'custom' ? 'custom' : 'class';
  const t = (leaf: string) => resolveLabel(ctx.t, ctx.widget.type, leaf);
  const labels: Record<RosterMode, string> = {
    class: t('rosterAuto'),
    custom: t('rosterCustom'),
  };
  const count = activeRoster
    ? (activeRoster.students?.length ?? activeRoster.studentCount ?? 0)
    : 0;
  const countText = ctx.t('widgetSettings.common.rosterStudentCount', {
    count,
    defaultValue: String(count),
  });

  return (
    <div
      id={id}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className="flex flex-col gap-1.5"
    >
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={(e) => handleRadioGroupKeyDown(e, MODES, onChange)}
        className="flex gap-1 bg-slate-100 rounded-lg p-1"
      >
        {MODES.map((option) => {
          const selected = mode === option;
          return (
            <button // no-tour-anchor: covered by the settings.field row anchor
              key={option}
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
      {mode === 'class' && widgetRoster.perWidget && (
        <select // no-tour-anchor: covered by the settings.field row anchor
          aria-label="Class"
          value={widgetRoster.rosterId ?? ''}
          disabled={disabled || rosters.length === 0}
          onChange={(e) => {
            if (e.target.value) widgetRoster.selectRoster(e.target.value);
          }}
          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
        >
          <option value="" disabled>
            Select class
          </option>
          {rosters.map((roster) => (
            <option key={roster.id} value={roster.id}>
              {`${roster.name} (${roster.studentCount})`}
            </option>
          ))}
        </select>
      )}
      {mode === 'class' && !widgetRoster.perWidget && (
        <p
          data-testid="roster-picker-status"
          className={`px-2 py-1.5 rounded-lg border text-xxs font-semibold truncate ${
            activeRoster
              ? 'bg-blue-50 border-blue-100 text-blue-800'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          }`}
        >
          {activeRoster
            ? `${t('rosterActive')}: ${activeRoster.name} · ${countText}`
            : t('rosterNone')}
        </p>
      )}
    </div>
  );
};
