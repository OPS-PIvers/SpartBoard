import React from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/components/common/TextField';
import { ItemEditPopover } from '@/components/widgets/faceEdit/ItemEditPopover';
import { tourAttr } from '@/config/tourAnchors';
import type { WidgetData } from '@/types';
import { parseLocalDateInput } from './utils';

export interface CountdownDraft {
  title: string;
  startDate: string;
  eventDate: string;
}

export const CountdownEditPopover: React.FC<{
  widget: WidgetData;
  anchorRef: React.RefObject<HTMLElement | null>;
  initial: CountdownDraft;
  onSave: (draft: CountdownDraft) => void;
  onClose: () => void;
}> = ({ widget, anchorRef, initial, onSave, onClose }) => {
  const { t } = useTranslation();
  const dateError = (value: string, showErrors: boolean) =>
    showErrors && !parseLocalDateInput(value)
      ? t('widgets.countdown.dateMissing')
      : undefined;

  return (
    <ItemEditPopover<CountdownDraft>
      label={t('widgets.countdown.edit')}
      anchorRef={anchorRef}
      initial={initial}
      isValid={(draft) =>
        !!parseLocalDateInput(draft.startDate) &&
        !!parseLocalDateInput(draft.eventDate)
      }
      onSave={onSave}
      onClose={onClose}
      doneAnchor={tourAttr('countdown.edit-done', widget.id, widget.type)}
    >
      {({ draft, set, showErrors, firstFieldRef }) => (
        <>
          <TextField
            label={t('widgetSettings.countdown.title')}
            autoComplete="off"
            inputRef={firstFieldRef}
            value={draft.title}
            onChange={(title) => set({ title })}
            placeholder={t('widgetSettings.countdown.titlePlaceholder')}
            anchor={tourAttr('countdown.edit-title', widget.id, widget.type)}
          />
          <TextField
            label={t('widgetSettings.countdown.eventDate')}
            type="date"
            value={draft.eventDate}
            onChange={(eventDate) => set({ eventDate })}
            error={dateError(draft.eventDate, showErrors)}
            anchor={tourAttr(
              'countdown.edit-event-date',
              widget.id,
              widget.type
            )}
          />
          <TextField
            label={t('widgetSettings.countdown.startDate')}
            type="date"
            value={draft.startDate}
            onChange={(startDate) => set({ startDate })}
            error={dateError(draft.startDate, showErrors)}
            anchor={tourAttr(
              'countdown.edit-start-date',
              widget.id,
              widget.type
            )}
          />
        </>
      )}
    </ItemEditPopover>
  );
};
