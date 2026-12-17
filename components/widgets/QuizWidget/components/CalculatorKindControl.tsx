import React from 'react';
import type { QuizCalculatorKind } from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';

const KIND_OPTIONS: { value: QuizCalculatorKind; label: string }[] = [
  { value: 'graphing', label: 'Graphing' },
  { value: 'scientific', label: 'Scientific' },
  { value: 'four-function', label: 'Four function' },
];

/** Which Desmos calculator a calculator stimulus shows; shared by the Stimuli tab and the picker. */
export const CalculatorKindControl: React.FC<{
  value: QuizCalculatorKind | undefined;
  onChange: (kind: QuizCalculatorKind) => void;
  anchor?: TourAnchorAttrs;
}> = ({ value, onChange, anchor }) => (
  <div className="flex flex-wrap items-center gap-2">
    <span className="text-xs font-semibold text-slate-600">Type</span>
    <SegmentedControl
      role="radiogroup"
      ariaLabel="Calculator type"
      value={value ?? 'graphing'}
      onChange={onChange}
      anchor={anchor}
      options={KIND_OPTIONS}
    />
  </div>
);
