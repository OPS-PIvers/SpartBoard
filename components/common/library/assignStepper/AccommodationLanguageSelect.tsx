// The Language select every accommodations editor shows; opens the app's own list.
import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';

export const AccommodationLanguageSelect: React.FC<{
  value: string | undefined;
  onChange: (language: string | undefined) => void;
  /** Language codes to offer after the empty choice. */
  languages: readonly string[];
  /** The empty choice's label, such as "English". */
  emptyLabel: string;
  anchor: TourAnchorAttrs;
}> = ({ value, onChange, languages, emptyLabel, anchor }) => (
  <span className="relative">
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || undefined)}
      aria-label="Language"
      {...anchor}
      className="h-8 min-w-44 max-w-full cursor-pointer appearance-none truncate rounded-lg border border-brand-blue-primary/40 bg-white pl-2.5 pr-8 text-sm font-semibold text-brand-blue-dark hover:bg-brand-blue-lighter/40 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary touch:h-11"
    >
      <option value="">{emptyLabel}</option>
      {languages.map((code) => (
        <option key={code} value={code}>
          {languageDisplayLabel(code)}
        </option>
      ))}
    </select>
    <ChevronDown
      className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-blue-primary"
      aria-hidden
    />
  </span>
);
