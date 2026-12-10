// Speak step for a Flashcards study assignment (docs/multilingual-pronunciation-engine.md §4.3, S10).
import React from 'react';
import { useTranslation } from 'react-i18next';
import { tourAttr } from '@/config/tourAnchors';
import { StepToggleRow } from './QuizStepRows';
import type { FlashcardsSpeakValue } from './flashcardsSpeakValue';

export interface FlashcardsSpeakStepProps {
  value: FlashcardsSpeakValue;
  onChange: (value: FlashcardsSpeakValue) => void;
  /** Level, attempts, Strict and Hear it, shown while Speak is on. */
  rules?: React.ReactNode;
}

export const FlashcardsSpeakStep: React.FC<FlashcardsSpeakStepProps> = ({
  value,
  onChange,
  rules,
}) => {
  const { t } = useTranslation();
  const showLabel = t(
    'flashcards.speak.assign.show',
    'Let students practice aloud'
  );
  const lockLabel = t('flashcards.speak.assign.lock', 'Lock Speak settings');

  return (
    <div className="space-y-1.5">
      <StepToggleRow
        label={showLabel}
        anchor={tourAttr('flashcards-speak.show')}
        checked={value.show}
        onChange={(show) => onChange({ ...value, show })}
      />
      {value.show && (
        <>
          <StepToggleRow
            label={lockLabel}
            hint={t(
              'flashcards.speak.assign.lockHelp',
              "Students use your attempts and Hear it settings and can't change them."
            )}
            anchor={tourAttr('flashcards-speak.lock')}
            checked={value.lock}
            onChange={(lock) => onChange({ ...value, lock })}
          />
          {rules}
        </>
      )}
    </div>
  );
};
