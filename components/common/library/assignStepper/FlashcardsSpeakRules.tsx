// Speak's Level, Attempts per card, Strict and Hear it, picked when assigning.
import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  FlashcardSpeakSettings,
  SpeakLanguage,
  SpeakPreset,
} from '@/types';
import { SPEAK_PRESET_IDS } from '@/config/pronunciationGroups';
import {
  SPEAK_ATTEMPTS_MAX,
  SPEAK_ATTEMPTS_MIN,
} from '@/config/flashcardsSpeakAdmin';
import { tourAttr } from '@/config/tourAnchors';
import { StepRow, StepToggleRow } from './QuizStepRows';
import {
  applySpeakPreset,
  setSpeakStrict,
} from '@/components/widgets/Flashcards/speak/speakEditorState';

export interface FlashcardsSpeakRulesProps {
  language: SpeakLanguage;
  value: FlashcardSpeakSettings;
  onChange: (value: FlashcardSpeakSettings) => void;
  /** The Speak check places these in "How students are checked", so tours get their own anchors there. */
  placement?: 'speak-step' | 'check-step';
}

const SELECT_CLASS =
  'h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800 focus:border-brand-blue-primary focus:outline-hidden';

const ATTEMPTS = Array.from(
  { length: SPEAK_ATTEMPTS_MAX - SPEAK_ATTEMPTS_MIN + 1 },
  (_, i) => SPEAK_ATTEMPTS_MIN + i
);

export const FlashcardsSpeakRules: React.FC<FlashcardsSpeakRulesProps> = ({
  language,
  value,
  onChange,
  placement = 'speak-step',
}) => {
  const { t } = useTranslation();
  const levelId = useId();
  const anchors =
    placement === 'check-step'
      ? {
          level: tourAttr('flashcards-check.speak-level'),
          attempts: tourAttr('flashcards-check.speak-attempts'),
          strict: tourAttr('flashcards-check.speak-strict'),
          example: tourAttr('flashcards-check.speak-example'),
        }
      : {
          level: tourAttr('flashcards-speak.level'),
          attempts: tourAttr('flashcards-speak.attempts'),
          strict: tourAttr('flashcards-speak.strict'),
          example: tourAttr('flashcards-speak.example'),
        };
  const attemptsId = useId();
  const presets: SpeakPreset[] =
    value.preset === 'custom'
      ? [...SPEAK_PRESET_IDS, 'custom']
      : [...SPEAK_PRESET_IDS];
  const strictLabel = t('flashcards.speak.editor.strict', 'Strict');
  const exampleLabel = t('flashcards.speak.editor.example', 'Hear it button');

  return (
    <div className="space-y-1.5">
      <StepRow
        label={t('flashcards.speak.editor.level', 'Level')}
        htmlFor={levelId}
      >
        <select
          id={levelId}
          value={value.preset}
          title={
            value.preset === 'custom'
              ? undefined
              : t(`flashcards.speak.editor.presets.${value.preset}Help`)
          }
          onChange={(event) =>
            onChange(
              applySpeakPreset(
                value,
                language,
                event.target.value as SpeakPreset
              )
            )
          }
          className={SELECT_CLASS}
          {...anchors.level}
        >
          {presets.map((preset) => (
            <option key={preset} value={preset}>
              {t(`flashcards.speak.editor.presets.${preset}`)}
            </option>
          ))}
        </select>
      </StepRow>
      <StepRow
        label={t('flashcards.speak.editor.attempts', 'Attempts per card')}
        htmlFor={attemptsId}
      >
        <select
          id={attemptsId}
          value={value.attempts}
          onChange={(event) =>
            onChange({ ...value, attempts: Number(event.target.value) })
          }
          className={SELECT_CLASS}
          {...anchors.attempts}
        >
          {ATTEMPTS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </StepRow>
      <StepToggleRow
        label={strictLabel}
        anchor={anchors.strict}
        checked={value.strict}
        onChange={(strict) => onChange(setSpeakStrict(value, strict))}
      />
      <StepToggleRow
        label={exampleLabel}
        anchor={anchors.example}
        checked={value.example}
        onChange={(example) => onChange({ ...value, example })}
      />
    </div>
  );
};
