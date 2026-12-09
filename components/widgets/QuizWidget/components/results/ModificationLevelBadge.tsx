// The "Level 1" / "Level 2" tag by a student who took a Modified version.
import React from 'react';
import { SessionBadge } from '@/components/common/sessionViews/SessionBadge';
import type { QuizResponse } from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  modificationLevelForResponse,
  type ModifiedSource,
} from '@/utils/quizCalcResponse';

export const ModificationLevelBadge: React.FC<{
  response: Pick<QuizResponse, 'studentUid' | 'modificationLevel'>;
  source: ModifiedSource | null | undefined;
}> = ({ response, source }) => {
  const level = modificationLevelForResponse(response, source);
  if (level === 0) return null;
  return (
    <span className="shrink-0">
      <SessionBadge tone="neutral" label={`Level ${level}`} />
    </span>
  );
};

/** The Students toolbar's "Mod" button: shows or hides the level tags. */
export const ModToggle: React.FC<{
  on: boolean;
  onChange: (on: boolean) => void;
  anchor: TourAnchorAttrs;
}> = ({ on, onChange, anchor }) => (
  <button
    type="button"
    onClick={() => onChange(!on)}
    aria-pressed={on}
    title={on ? 'Hide levels' : 'Show levels'}
    {...anchor}
    className={`whitespace-nowrap rounded-md border border-brand-gray-lighter font-sans font-semibold transition-colors ${
      on
        ? 'bg-brand-blue-lighter text-brand-blue-dark'
        : 'bg-white text-brand-gray-primary hover:text-brand-gray-dark'
    }`}
    style={{
      fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
      padding: 'min(3px, 0.8cqmin) min(8px, 2cqmin)',
    }}
  >
    Mod
  </button>
);
