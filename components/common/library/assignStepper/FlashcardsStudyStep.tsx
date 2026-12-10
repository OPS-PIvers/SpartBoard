// Study settings step for a Flashcards study resource: what students start with, locked or not.
import React from 'react';
import type { FlashcardStudySettings, FlashcardTestType } from '@/types';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { isMcAvailable } from '@/components/widgets/Flashcards/utils/flashcardAssign';
import {
  FLASHCARD_SIDE_OPTIONS,
  FLASHCARD_TEST_TYPE_OPTIONS,
} from '@/components/widgets/Flashcards/utils/flashcardAssignOptions';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { StepRow, StepSubRows, StepToggleRow } from './QuizStepRows';

export interface FlashcardsStudyStepProps {
  value: FlashcardStudySettings;
  onChange: (value: FlashcardStudySettings) => void;
  cardCount: number;
}

export const FlashcardsStudyStep: React.FC<FlashcardsStudyStepProps> = ({
  value,
  onChange,
  cardCount,
}) => {
  const update = (patch: Partial<FlashcardStudySettings>): void =>
    onChange({ ...value, ...patch });
  const mcAvailable = isMcAvailable(cardCount);
  const toggleTestType = (type: FlashcardTestType, on: boolean): void => {
    const next = on
      ? [...value.testTypes.filter((t) => t !== type), type]
      : value.testTypes.filter((t) => t !== type);
    // The player always keeps one question type.
    if (next.length > 0) update({ testTypes: next });
  };

  return (
    <div className="space-y-1.5">
      <StepRow label="Show first" wrap>
        <SegmentedControl
          role="radiogroup"
          ariaLabel="Show first"
          anchor={tourAttr('flashcards-study.show-first')}
          options={FLASHCARD_SIDE_OPTIONS}
          value={value.showFirst}
          onChange={(showFirst) => update({ showFirst })}
        />
      </StepRow>
      <StepToggleRow
        label="Shuffle"
        anchor={tourAttr('flashcards-study.shuffle')}
        checked={value.shuffle}
        onChange={(shuffle) => update({ shuffle })}
      />
      <StepToggleRow
        label="Strict mode"
        title="Write and Test require exact spelling, accents, and articles."
        anchor={tourAttr('flashcards-study.strict')}
        checked={value.strict}
        onChange={(strict) => update({ strict })}
      />
      <StepRow label="Test question types" />
      <StepSubRows>
        {FLASHCARD_TEST_TYPE_OPTIONS.map((option) => {
          const disabled = option.value === 'mc' && !mcAvailable;
          const checked = !disabled && value.testTypes.includes(option.value);
          const onlyOne =
            checked &&
            value.testTypes.filter((t) => t !== 'mc' || mcAvailable).length ===
              1;
          return (
            <StepToggleRow
              key={option.value}
              label={option.label}
              title={
                disabled ? 'Multiple choice needs at least 4 cards.' : undefined
              }
              unavailable={disabled}
              disabled={disabled || onlyOne}
              anchor={tourFieldAttr(
                'flashcards-study.test-type',
                'assign',
                option.value
              )}
              checked={checked}
              onChange={(on) => toggleTestType(option.value, on)}
            />
          );
        })}
      </StepSubRows>
      <div className="border-t border-slate-100 pt-1.5">
        <StepToggleRow
          label="Lock study settings"
          anchor={tourAttr('flashcards-study.lock')}
          checked={value.locked}
          onChange={(locked) => update({ locked })}
        />
      </div>
    </div>
  );
};
