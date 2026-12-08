import { Button } from '@/components/common/Button';
import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

/** Empty and error states on Caseload and Student supports: a title, one short line and at most one action. */
export const CaseloadMessage: React.FC<{
  title: string;
  body?: string;
  action?: { label: string; onClick: () => void; anchor: TourAnchorAttrs };
}> = ({ title, body, action }) => (
  <div className="flex flex-1 flex-col items-center px-6 py-16 text-center">
    <p className="text-base font-semibold text-slate-800">{title}</p>
    {body && <p className="mt-1 text-sm text-slate-500">{body}</p>}
    {action && (
      <Button
        type="button"
        onClick={action.onClick}
        {...action.anchor}
        textCase="sentence"
        className="mt-4"
      >
        {action.label}
      </Button>
    )}
  </div>
);
