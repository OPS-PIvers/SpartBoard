import React, { useId, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { ToggleRow } from '@/components/common/ToggleRow';

interface LimitsAndEditingProps {
  maxPostsPerStudent: number;
  allowStudentEdit: boolean;
  allowStudentDelete: boolean;
  widgetId: string;
  widgetType: string;
  onChange: (patch: {
    maxPostsPerStudent?: number;
    allowStudentEdit?: boolean;
    allowStudentDelete?: boolean;
  }) => void;
}

const PRESETS = [
  { value: 0, label: 'Unlimited' },
  { value: 1, label: '1' },
  { value: 3, label: '3' },
  { value: 5, label: '5' },
];

export const LimitsAndEditing: React.FC<LimitsAndEditingProps> = ({
  maxPostsPerStudent,
  allowStudentEdit,
  allowStudentDelete,
  widgetId,
  widgetType,
  onChange,
}) => {
  const customId = useId();
  const [customOpen, setCustomOpen] = useState(
    !PRESETS.some((p) => p.value === maxPostsPerStudent)
  );
  const [customText, setCustomText] = useState<string | null>(null);
  const isCustom =
    customOpen || !PRESETS.some((p) => p.value === maxPostsPerStudent);

  return (
    <div className="space-y-3">
      <fieldset
        {...tourAttr('activity-wall-editor.max-posts', widgetId, widgetType)}
      >
        <legend className="text-sm font-bold text-slate-700">
          Max posts per student
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {PRESETS.map((preset) => {
            const selected = !isCustom && maxPostsPerStudent === preset.value;
            return (
              // no-tour-anchor: one preset per limit, the tour points at the Max posts group
              <button
                key={preset.value}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setCustomOpen(false);
                  setCustomText(null);
                  onChange({ maxPostsPerStudent: preset.value });
                }}
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
                  selected
                    ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={isCustom}
            {...tourAttr(
              'activity-wall-editor.max-posts-custom',
              widgetId,
              widgetType
            )}
            onClick={() => {
              setCustomOpen(true);
              setCustomText(null);
              onChange({ maxPostsPerStudent: 10 });
            }}
            className={`rounded-xl border px-3 py-2 text-sm font-semibold transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
              isCustom
                ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Custom
          </button>
        </div>
        {isCustom && (
          <div className="mt-2">
            <label
              className="mb-1 block text-sm font-semibold text-slate-700"
              htmlFor={customId}
            >
              Custom limit
            </label>
            <input
              id={customId}
              {...tourAttr(
                'activity-wall-editor.max-posts-custom-input',
                widgetId,
                widgetType
              )}
              type="number"
              min={1}
              max={999}
              value={customText ?? String(maxPostsPerStudent)}
              onChange={(event) => {
                setCustomOpen(true);
                setCustomText(event.target.value);
                const parsed = Number.parseInt(event.target.value, 10);
                if (parsed >= 1)
                  onChange({ maxPostsPerStudent: Math.min(999, parsed) });
              }}
              onBlur={() => setCustomText(null)}
              className="w-32 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
            />
          </div>
        )}
      </fieldset>

      <div className="divide-y divide-slate-200/70">
        <ToggleRow
          className="py-2.5"
          labelClassName="text-sm font-semibold text-slate-700"
          label="Students may edit their posts"
          checked={allowStudentEdit}
          onChange={(next) => onChange({ allowStudentEdit: next })}
          anchor={tourAttr(
            'activity-wall-editor.allow-edit',
            widgetId,
            widgetType
          )}
        />
        <ToggleRow
          className="py-2.5"
          labelClassName="text-sm font-semibold text-slate-700"
          label="Students may delete their posts"
          checked={allowStudentDelete}
          onChange={(next) => onChange({ allowStudentDelete: next })}
          anchor={tourAttr(
            'activity-wall-editor.allow-delete',
            widgetId,
            widgetType
          )}
        />
      </div>
      <p className="text-xs text-slate-600">Only while the wall is open.</p>
    </div>
  );
};
