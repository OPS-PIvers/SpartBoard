import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  StandingAccommodationRules,
  type StandingAccommodationRulesProps,
} from './StandingAccommodationRules';

export interface AccommodationsPanelProps {
  title: string;
  back?: { label: string; onClick: () => void; anchor: TourAnchorAttrs };
  headerEnd?: React.ReactNode;
  notice?: React.ReactNode;
  rules: Omit<StandingAccommodationRulesProps, 'only'>;
  children?: React.ReactNode;
  footer: React.ReactNode;
}

export const AccommodationsPanel: React.FC<AccommodationsPanelProps> = ({
  title,
  back,
  headerEnd,
  notice,
  rules,
  children,
  footer,
}) => (
  <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-xl border-b border-brand-blue-primary/20 bg-brand-blue-lighter px-4 py-3">
      <div className="min-w-0">
        {back && (
          <TextLinkButton
            onClick={back.onClick}
            anchor={back.anchor}
            icon={ChevronLeft}
            size="sm"
            className="mb-1 min-h-8"
          >
            {back.label}
          </TextLinkButton>
        )}
        <h3 className="break-words text-base font-bold text-brand-blue-dark">
          {title}
        </h3>
      </div>
      {headerEnd}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto scroll-inset px-4 py-3 pb-6">
      {notice}
      <div data-accommodation-rules>
        <StandingAccommodationRules {...rules} />
      </div>
      {children}
    </div>
    <div className="flex flex-col items-center gap-2 border-t border-slate-200 px-3 py-3">
      {footer}
    </div>
  </div>
);
