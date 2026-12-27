import { Button } from '@/components/common/Button';
import React from 'react';
import { Plus } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { WidgetType } from '@/types';

export type PartnerCardFrameProps = {
  partner: WidgetType;
  present: boolean;
  addLabel: string;
  onAdd: () => void;
  id?: string;
  labelId?: string;
  children: React.ReactNode;
};

export const PartnerCardFrame: React.FC<PartnerCardFrameProps> = ({
  partner,
  present,
  addLabel,
  onAdd,
  id,
  labelId,
  children,
}) => {
  const titleId = labelId ?? (id ? `${id}-title` : undefined);
  return (
    <div>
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
