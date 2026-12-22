import React from 'react';
import { Checkbox } from '@/components/common/Checkbox';
import { tourTypeAttr } from '@/config/tourAnchors';
import { DraftNumberInput } from './DraftNumberInput';

export const SelectCountControl: React.FC<{
  value: number | undefined;
  correctCount: number;
  optionCount: number;
  onChange: (value: number | undefined) => void;
}> = ({ value, correctCount, optionCount, onChange }) => {
  const min = Math.max(1, correctCount);
  return (
    <div className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-300 rounded-lg">
      <Checkbox
        checked={value !== undefined}
        onChange={(checked) => onChange(checked ? min : undefined)}
        label="Limit selections"
        labelClassName="block text-xs font-bold text-slate-700"
        className="select-none"
        title="Students can't select more answers than this."
        anchor={tourTypeAttr('quiz-editor.select-count', 'quiz')}
      />
      {value !== undefined && (
        <DraftNumberInput
          aria-label="Number of selections"
          integer
          min={min}
          max={Math.max(min, optionCount)}
          value={value}
          onCommit={onChange}
          className="w-16! py-0.5!"
          anchor={tourTypeAttr('quiz-editor.select-count-number', 'quiz')}
        />
      )}
    </div>
  );
};
