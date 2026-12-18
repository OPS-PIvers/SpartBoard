import { Button } from '@/components/common/Button';
import React from 'react';
import { Plus } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { WidgetType } from '@/types';

export type PartnerCardFrameProps = {
  partner: WidgetType;
  name: string;
  present: boolean;
  addLabel: string;
  onAdd: () => void;
  id?: string;
  labelId?: string;
  showTitle?: boolean;
  children: React.ReactNode;
};

export const PartnerCardFrame: React.FC<PartnerCardFrameProps> = ({
  partner,
  name,
  present,
  addLabel,
  onAdd,
  id,
  labelId,
  showTitle = false,
  children,
}) => {
  const titleId = labelId ?? (id ? `${id}-title` : undefined);
  return (
    <div className={showTitle ? 'flex flex-col gap-1.5' : undefined}>
      {showTitle && (
        <span id={titleId} className="text-xs font-semibold text-slate-700">
          {name}
        </span>
      )}
      <div
        id={id}
        role="group"
        aria-labelledby={titleId}
        data-partner={partner}
        data-partner-present={present}
        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1"
      >
        {children}
        {!present && (
          <div className="flex flex-col gap-2 pb-2">
            <Button
              type="button"
              onClick={onAdd}
              {...tourFieldAttr('settings.partner-add', partner, 'add')}
              textCase="sentence"
              size="sm"
              className="self-start"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {addLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
