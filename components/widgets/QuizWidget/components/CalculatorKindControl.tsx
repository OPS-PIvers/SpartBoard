import React from 'react';
import type { QuizStimulus } from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { Checkbox } from '@/components/common/Checkbox';
import { CALCULATOR_KINDS } from '@/utils/quizStimuli';

/** Calculator type and whether students can change it; shared by the Stimuli tab and the picker. */
export const CalculatorKindControl: React.FC<{
  stimulus: QuizStimulus;
  onChange: (updates: Partial<QuizStimulus>) => void;
  anchor?: TourAnchorAttrs;
  switchAnchor?: TourAnchorAttrs;
}> = ({ stimulus, onChange, anchor, switchAnchor }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
    <div className="flex items-center gap-2">
      <span className="text-xs font-semibold text-slate-600">Type</span>
      <SegmentedControl
        role="radiogroup"
        ariaLabel="Calculator type"
        value={stimulus.calculator ?? 'graphing'}
        onChange={(calculator) => onChange({ calculator })}
        anchor={anchor}
        options={CALCULATOR_KINDS.map((k) => ({
          value: k.value,
          label: k.label,
        }))}
      />
    </div>
    <Checkbox
      size="sm"
      checked={stimulus.calculatorSwitch ?? false}
      onChange={(checked) =>
        onChange({ calculatorSwitch: checked ? true : undefined })
      }
      label="Students can change the type"
      anchor={switchAnchor}
    />
  </div>
);
