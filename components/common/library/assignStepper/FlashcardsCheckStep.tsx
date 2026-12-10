import React from 'react';
import type { FlashcardMasteryThreshold, FlashcardTestType } from '@/types';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { isMcAvailable } from '@/components/widgets/Flashcards/utils/flashcardAssign';
import {
  FLASHCARD_MODE_OPTIONS,
  FLASHCARD_SIDE_OPTIONS,
  FLASHCARD_TEST_TYPE_OPTIONS,
} from '@/components/widgets/Flashcards/utils/flashcardAssignOptions';
import type { FlashcardsCheckValue } from './flashcardsCheckValue';
import { DEFINITION_MODES } from '@/components/flashcards/playerUtils';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { StepRow, StepSubRows, StepToggleRow } from './QuizStepRows';

export interface FlashcardsCheckContext {
  cardCount: number;
  /** Speak is available for this set (flag and language). */
  speakAvailable?: boolean;
  /** Some cards have no definition, so Write and Test are left out. */
  termOnly?: boolean;
}

export interface FlashcardsCheckStepProps extends FlashcardsCheckContext {
  value: FlashcardsCheckValue;
  onChange: (value: FlashcardsCheckValue) => void;
  /** Speak mode's Level, attempts, Strict and Hear it controls. */
  speakRules?: React.ReactNode;
}

const MASTERY_MIN = 2;
const MASTERY_MAX = 4;

const parseMastery = (raw: string): FlashcardMasteryThreshold | null => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= MASTERY_MIN && n <= MASTERY_MAX
    ? (n as FlashcardMasteryThreshold)
    : null;
};

export const FlashcardsCheckStep: React.FC<FlashcardsCheckStepProps> = ({
  value,
  onChange,
  cardCount,
  speakAvailable = false,
  termOnly = false,
  speakRules,
}) => {
  const update = (patch: Partial<FlashcardsCheckValue>): void =>
    onChange({ ...value, ...patch });
  const mcAvailable = isMcAvailable(cardCount);
  const toggleTestType = (type: FlashcardTestType, on: boolean): void =>
    update({
      testTypes: on
        ? [...value.testTypes.filter((t) => t !== type), type]
        : value.testTypes.filter((t) => t !== type),
    });
  const baseModes = termOnly
    ? FLASHCARD_MODE_OPTIONS.filter(
        (option) => !DEFINITION_MODES.includes(option.value)
      )
    : FLASHCARD_MODE_OPTIONS;
  const modeOptions = speakAvailable
    ? [...baseModes, { value: 'speak' as const, label: 'Speak' }]
    : baseModes;
  const speakMode = value.checkMode === 'speak';
  const noTestTypes =
    value.checkMode === 'test' &&
    !value.testTypes.some((type) => type !== 'mc' || mcAvailable);

  return (
    <div className="space-y-1.5">
      <StepRow label="Mode" wrap>
        <SegmentedControl
          role="radiogroup"
          ariaLabel="Mode"
          className="max-w-full flex-wrap"
          anchor={tourAttr('flashcards-check.mode')}
          options={modeOptions}
          value={value.checkMode}
          onChange={(checkMode) => update({ checkMode })}
        />
      </StepRow>
      {speakMode && speakRules}
      {speakMode && !speakRules && (
        <p className="text-sm text-slate-600">
          Students say each term aloud. Attempts per card come from this
          set&rsquo;s Speak settings.
        </p>
      )}
      {!speakMode && (
        <StepRow label="Show first" wrap>
          <SegmentedControl
            role="radiogroup"
            ariaLabel="Show first"
            anchor={tourAttr('flashcards-check.show-first')}
            options={FLASHCARD_SIDE_OPTIONS}
            value={value.showFirst}
            onChange={(showFirst) => update({ showFirst })}
          />
        </StepRow>
      )}

      {value.checkMode !== 'flashcards' && !speakMode && (
        <StepToggleRow
          label="Strict mode"
          anchor={tourAttr('flashcards-check.strict')}
          checked={value.strict}
          onChange={(strict) => update({ strict })}
        />
      )}

      {value.checkMode === 'test' && (
        <>
          <StepRow label="Question types" />
          <StepSubRows>
            {FLASHCARD_TEST_TYPE_OPTIONS.map((option) => {
              const disabled = option.value === 'mc' && !mcAvailable;
              return (
                <StepToggleRow
                  key={option.value}
                  label={option.label}
                  title={
                    disabled
                      ? 'Multiple choice needs at least 4 cards.'
                      : undefined
                  }
                  unavailable={disabled}
                  disabled={disabled}
                  anchor={tourFieldAttr(
                    'flashcards-check.test-type',
                    'assign',
                    option.value
                  )}
                  checked={!disabled && value.testTypes.includes(option.value)}
                  onChange={(on) => toggleTestType(option.value, on)}
                />
              );
            })}
            {noTestTypes && (
              <p role="alert" className="text-xs font-bold text-rose-600">
                Choose at least one question type.
              </p>
            )}
          </StepSubRows>
        </>
      )}

      {value.checkMode === 'flashcards' && (
        <StepRow
          label="Correct in a row to master"
          htmlFor="flashcards-check-mastery"
          title="Correct answers in a row before a card counts as mastered"
        >
          <input
            id="flashcards-check-mastery"
            {...tourAttr('flashcards-check.mastery')}
            type="number"
            min={MASTERY_MIN}
            max={MASTERY_MAX}
            step={1}
            value={value.masteryThreshold}
            onChange={(event) => {
              const masteryThreshold = parseMastery(event.target.value);
              if (masteryThreshold !== null) update({ masteryThreshold });
            }}
            className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
          />
        </StepRow>
      )}
    </div>
  );
};
