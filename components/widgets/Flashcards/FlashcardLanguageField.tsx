import React, { useState } from 'react';
import {
  FLASHCARD_LANGUAGES,
  describeLanguageTag,
  isFlashcardLanguagePreset,
} from './utils/flashcardLanguages';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';

const OTHER = '__other__';

const FONT_SIZE = 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))';

const FIELD_STYLE = {
  padding: 'min(8px, 2cqmin)',
  fontSize: FONT_SIZE,
} as const;

const FIELD_CLASS =
  'mt-1 w-full rounded-xl border border-slate-200 bg-white text-slate-800 outline-hidden focus:border-rose-400 focus:ring-2 focus:ring-rose-500/20';

interface FlashcardLanguageFieldProps {
  label: string;
  value: string;
  onChange: (tag: string) => void;
  tourField?: string;
  /** Shown as a column heading with a small text menu beside it. */
  heading?: string;
}

export const FlashcardLanguageField: React.FC<FlashcardLanguageFieldProps> = ({
  label,
  value,
  onChange,
  tourField,
  heading,
}) => {
  const [otherOpen, setOtherOpen] = useState(
    () => value.trim() !== '' && !isFlashcardLanguagePreset(value)
  );
  const selectId = `flashcard-language-${label.replace(/\s+/g, '-').toLowerCase()}`;
  const customName = describeLanguageTag(value);

  const picker = (
    <Select
      id={selectId}
      size="scaled"
      look={heading ? 'quiet' : 'boxed'}
      scaledFontSize={FONT_SIZE}
      className={heading ? 'min-w-0' : 'mt-1'}
      value={otherOpen ? OTHER : value || 'en-US'}
      onChange={(next) => {
        if (next === OTHER) {
          setOtherOpen(true);
          if (isFlashcardLanguagePreset(value)) onChange('');
          return;
        }
        setOtherOpen(false);
        onChange(next);
      }}
      aria-label={heading ? label : undefined}
      anchor={
        tourField
          ? tourFieldAttr('flashcards.language-select', 'flashcards', tourField)
          : undefined
      }
      options={[
        ...FLASHCARD_LANGUAGES.map((language) => ({
          value: language.tag,
          label: language.label,
        })),
        { value: OTHER, label: 'Other language…' },
      ]}
    />
  );

  return (
    <div className="min-w-0">
      {heading ? (
        <div className="flex min-w-0 items-center gap-2">
          <SectionLabel
            size="inherit"
            weight="black"
            block={false}
            className="shrink-0"
            htmlFor={selectId}
            style={{
              fontSize:
                'calc(min(11px, 3.4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {heading}
          </SectionLabel>
          {picker}
        </div>
      ) : (
        <>
          <SectionLabel
            size="inherit"
            weight="black"
            block={false}
            htmlFor={selectId}
            style={{
              fontSize:
                'calc(min(10px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {label}
          </SectionLabel>
          {picker}
        </>
      )}
      {otherOpen && (
        <>
          <input
            aria-label={`${label} code`}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            {...(tourField
              ? tourFieldAttr(
                  'flashcards.language-code',
                  'flashcards',
                  tourField
                )
              : {})}
            className={FIELD_CLASS}
            style={FIELD_STYLE}
            placeholder="Language code, like vi or so"
          />
          <p
            className="mt-1 text-slate-500"
            style={{
              fontSize:
                'calc(min(10px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {customName ?? 'Enter a language code, like vi for Vietnamese.'}
          </p>
        </>
      )}
    </div>
  );
};
