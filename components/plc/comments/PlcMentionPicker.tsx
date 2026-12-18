import React from 'react';
import { useTranslation } from 'react-i18next';
import type { MentionCandidate } from './mentionUtils';
import { tourFieldAttr } from '@/config/tourAnchors';

interface PlcMentionPickerProps {
  candidates: MentionCandidate[];
  activeIndex: number;
  onSelect: (candidate: MentionCandidate) => void;
  onHoverIndex: (index: number) => void;
  idPrefix: string;
}

export const PlcMentionPicker: React.FC<PlcMentionPickerProps> = ({
  candidates,
  activeIndex,
  onSelect,
  onHoverIndex,
  idPrefix,
}) => {
  const { t } = useTranslation();

  if (candidates.length === 0) {
    return (
      <div
        className="absolute z-10 mt-1 w-64 rounded-xl border border-slate-200 bg-white shadow-lg p-3 text-xxs text-slate-500"
        role="status"
      >
        {t('plcDashboard.comments.mentionNoMatch', {
          defaultValue: 'No teammates match',
        })}
      </div>
    );
  }

  return (
    <ul
      role="listbox"
      aria-label={t('plcDashboard.comments.mentionListLabel', {
        defaultValue: 'Mention a teammate',
      })}
      className="absolute z-10 mt-1 w-64 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg py-1"
    >
      {candidates.map((candidate, index) => {
        const isActive = index === activeIndex;
        return (
          <li key={candidate.uid} role="presentation">
            <button
              {...tourFieldAttr(
                'plc-comments.mention',
                'plc',
                `row-${index + 1}`
              )}
              type="button"
              id={`${idPrefix}-opt-${index}`}
              role="option"
              aria-selected={isActive}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(candidate);
              }}
              onMouseEnter={() => onHoverIndex(index)}
              className={`w-full text-left px-3 py-1.5 flex flex-col gap-0.5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
                isActive ? 'bg-brand-blue-primary/10' : 'hover:bg-slate-50'
              }`}
            >
              <span className="text-xs font-semibold text-slate-800 truncate">
                {candidate.displayName}
              </span>
              {candidate.email && (
                <span className="text-xxs text-slate-500 truncate">
                  {candidate.email}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
};
