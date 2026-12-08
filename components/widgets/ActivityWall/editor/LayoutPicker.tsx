import React from 'react';
import type { ActivityWallLayout } from '@/types';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { LAYOUT_OPTIONS } from './layoutOptions';

interface LayoutPickerProps {
  value: ActivityWallLayout | null;
  onSelect: (layout: ActivityWallLayout) => void;
  widgetId: string;
  widgetType: string;
}

/** Step 1 of the wall editor: pick the layout from a visual card grid. */
export const LayoutPicker: React.FC<LayoutPickerProps> = ({
  value,
  onSelect,
  widgetId,
  widgetType,
}) => (
  <div
    role="group"
    aria-label="Wall layout"
    {...tourAttr('activity-wall-editor.layout-picker', widgetId, widgetType)}
    className="grid grid-cols-2 gap-3 sm:grid-cols-3"
  >
    {LAYOUT_OPTIONS.map((option) => {
      const selected = value === option.layout;
      return (
        <button
          key={option.layout}
          type="button"
          {...tourFieldAttr(
            'activity-wall-editor.layout-card',
            widgetType,
            option.layout
          )}
          aria-pressed={selected}
          onClick={() => onSelect(option.layout)}
          className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
            selected
              ? 'border-brand-blue-primary bg-brand-blue-primary/5 shadow-xs'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="h-10 w-16 text-brand-blue-primary">
            {option.sketch}
          </span>
          <span className="text-sm font-bold text-slate-800">
            {option.label}
          </span>
          <span className="text-xs text-slate-600">{option.description}</span>
        </button>
      );
    })}
  </div>
);
