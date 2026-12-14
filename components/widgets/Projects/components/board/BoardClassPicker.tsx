import React from 'react';
import { tourAttr } from '@/config/tourAnchors';
import type { BoardClassOption } from '../../boardHelpers';
import { Select } from '@/components/common/Select';

interface BoardClassPickerProps {
  widgetId: string;
  options: BoardClassOption[];
  value: string | null;
  onChange: (classId: string) => void;
}

const chipStyle: React.CSSProperties = {
  padding: 'min(4px, 0.9cqmin) min(9px, 2cqmin)',
  fontSize: 'calc(min(12px, 3.6cqmin) * var(--widget-text-scale, 1))',
  maxWidth: 'min(180px, 34cqmin)',
};

/** D32 — the board's own class, chosen from the run's classes only. */
export const BoardClassPicker: React.FC<BoardClassPickerProps> = ({
  widgetId,
  options,
  value,
  onChange,
}) => {
  const current = options.find((o) => o.id === value);
  if (options.length <= 1) {
    return (
      <span
        {...tourAttr('projects.class-picker', widgetId, 'projects')}
        title={current?.label}
        className="shrink truncate rounded-full border border-slate-200 bg-white/70 font-semibold text-slate-600"
        style={chipStyle}
      >
        {current?.label ?? 'No class'}
      </span>
    );
  }
  return (
    <Select
      anchor={tourAttr('projects.class-picker', widgetId, 'projects')}
      aria-label="Class"
      title={current?.label}
      size="scaled"
      scaledFontSize={chipStyle.fontSize as string}
      className="w-auto min-w-0 shrink max-w-[min(180px,34cqmin)]"
      value={value ?? ''}
      onChange={onChange}
      options={options.map((option) => ({
        value: option.id,
        label: option.label,
      }))}
    />
  );
};
