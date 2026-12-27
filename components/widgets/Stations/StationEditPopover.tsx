import React from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/components/common/TextField';
import { ItemEditPopover } from '@/components/widgets/faceEdit/ItemEditPopover';
import { tourAttr } from '@/config/tourAnchors';
import type { Station, WidgetData } from '@/types';

export interface StationDraft {
  title: string;
  description: string;
  maxStudents: string;
}

export const StationEditPopover: React.FC<{
  widget: WidgetData;
  anchorRef: React.RefObject<HTMLElement | null>;
  station: Station | null;
  onSave: (draft: StationDraft) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}> = ({ widget, anchorRef, station, onSave, onDelete, onClose }) => {
  const { t } = useTranslation();
  return (
    <ItemEditPopover<StationDraft>
      label={
        station
          ? t('widgets.stations.editStation')
          : t('widgetSettings.stations.addStation')
      }
      anchorRef={anchorRef}
      initial={{
        title: station?.title ?? '',
        description: station?.description ?? '',
        maxStudents: station?.maxStudents?.toString() ?? '',
      }}
      isValid={(draft) => draft.title.trim() !== ''}
      onSave={onSave}
      onClose={onClose}
      onDelete={station ? () => onDelete(station.id) : undefined}
      doneAnchor={tourAttr('stations.edit-done', widget.id, widget.type)}
      deleteAnchor={tourAttr('stations.edit-delete', widget.id, widget.type)}
    >
      {({ draft, set, showErrors, firstFieldRef }) => (
        <>
          <TextField
            label={t('widgets.stations.title')}
            autoComplete="off"
            inputRef={firstFieldRef}
            value={draft.title}
            onChange={(title) => set({ title })}
            error={
              showErrors && !draft.title.trim()
                ? t('widgets.stations.titleMissing')
                : undefined
            }
            anchor={tourAttr('stations.edit-title', widget.id, widget.type)}
          />
          <TextField
            label={t('widgets.stations.description')}
            autoComplete="off"
            value={draft.description}
            onChange={(description) => set({ description })}
            anchor={tourAttr(
              'stations.edit-description',
              widget.id,
              widget.type
            )}
          />
          <TextField
            label={t('widgets.stations.maxStudents')}
            autoComplete="off"
            inputMode="numeric"
            value={draft.maxStudents}
            onChange={(value) => set({ maxStudents: value.replace(/\D/g, '') })}
            placeholder={t('widgets.stations.noLimit')}
            anchor={tourAttr('stations.edit-max', widget.id, widget.type)}
          />
        </>
      )}
    </ItemEditPopover>
  );
};
