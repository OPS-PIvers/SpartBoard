// Gear menu on the rubric grading panel: the teacher's saved grading preferences.
import React, { useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import type { RubricLevelOrder } from '@/types';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { tourTypeAttr } from '@/config/tourAnchors';
import { ToggleRow } from '@/components/common/ToggleRow';
import { AnchoredPanel } from '@/components/common/Popover';

interface RubricGradingSettingsProps {
  order: RubricLevelOrder;
  onOrderChange: (order: RubricLevelOrder) => void;
  autoAdvance: boolean;
  onAutoAdvanceChange: (on: boolean) => void;
  openNext: boolean;
  onOpenNextChange: (on: boolean) => void;
}

export const RubricGradingSettings: React.FC<RubricGradingSettingsProps> = ({
  order,
  onOrderChange,
  autoAdvance,
  onAutoAdvanceChange,
  openNext,
  onOpenNextChange,
}) => {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        {...tourTypeAttr('quiz-grading.rubric-settings', 'quiz')}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Rubric settings"
        title="Rubric settings"
        className={`touch-target-expand flex h-8 w-7 items-center justify-center rounded-md transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-brand-blue-primary ${
          open ? 'bg-slate-100 text-slate-700' : 'text-slate-500'
        }`}
      >
        <Settings className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <AnchoredPanel
          label="Rubric settings"
          anchorRef={buttonRef}
          onClose={() => setOpen(false)}
          width={320}
          padding="none"
          className="divide-y divide-slate-200"
          captureEscape
        >
          <ToggleRow
            layout="row"
            size="sm"
            className="min-h-11 px-3 py-2.5 hover:bg-slate-50"
            labelClassName="text-sm font-semibold text-slate-800"
            label="Auto-advance to next category"
            checked={autoAdvance}
            onChange={onAutoAdvanceChange}
            anchor={tourTypeAttr('quiz-grading.rubric-auto-advance', 'quiz')}
          />
          <ToggleRow
            layout="row"
            size="sm"
            className="min-h-11 px-3 py-2.5 hover:bg-slate-50"
            labelClassName="text-sm font-semibold text-slate-800"
            label="Auto-open next category"
            disabled={!autoAdvance}
            checked={autoAdvance && openNext}
            onChange={onOpenNextChange}
            anchor={tourTypeAttr('quiz-grading.rubric-open-next', 'quiz')}
          />
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="whitespace-nowrap text-sm font-semibold text-slate-800">
              Level order
            </span>
            <SegmentedControl<RubricLevelOrder>
              role="radiogroup"
              ariaLabel="Level order"
              value={order}
              onChange={onOrderChange}
              anchor={tourTypeAttr('quiz-grading.rubric-order', 'quiz')}
              options={[
                { value: 'high-first', label: 'Highest' },
                { value: 'low-first', label: 'Lowest' },
              ]}
            />
          </div>
        </AnchoredPanel>
      )}
    </div>
  );
};
