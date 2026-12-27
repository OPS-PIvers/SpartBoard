import React from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/common/Checkbox';
import { TextField } from '@/components/common/TextField';
import { ItemEditPopover } from '@/components/widgets/faceEdit/ItemEditPopover';
import { TimeRangeFields } from '@/components/widgets/faceEdit/TimeRangeFields';
import { tourAttr } from '@/config/tourAnchors';
import type { ScheduleItem, WidgetData } from '@/types';
import { getItemDurationSeconds } from './utils';

export interface EventDraft {
  task: string;
  startTime: string;
  endTime: string;
  minutes: string;
  seconds: string;
  todayOnly: boolean;
}

const digits = (value: string) => value.replace(/\D/g, '').slice(0, 3);

export const ScheduleEventPopover: React.FC<{
  widget: WidgetData;
  anchorRef: React.RefObject<HTMLElement | null>;
  event: (ScheduleItem & { id: string }) | null;
  scheduleDays: string;
  onSave: (draft: EventDraft) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}> = ({
  widget,
  anchorRef,
  event,
  scheduleDays,
  onSave,
  onDelete,
  onClose,
}) => {
  const { t } = useTranslation();
  const duration = event ? getItemDurationSeconds(event) : 0;
  return (
    <ItemEditPopover<EventDraft>
      label={
        event
          ? t('widgets.schedule.editEvent')
          : t('widgetSettings.schedule.addEvent')
      }
      anchorRef={anchorRef}
      initial={{
        task: event?.task ?? '',
        startTime: event?.startTime ?? event?.time ?? '',
        endTime: event?.endTime ?? '',
        minutes: String(Math.floor(duration / 60)),
        seconds: String(duration % 60),
        todayOnly: false,
      }}
      isValid={(draft) => draft.task.trim() !== ''}
      onSave={onSave}
      onClose={onClose}
      onDelete={event ? () => onDelete(event.id) : undefined}
      doneAnchor={tourAttr('schedule.edit-done', widget.id, widget.type)}
      deleteAnchor={tourAttr('schedule.edit-delete', widget.id, widget.type)}
    >
      {({ draft, set, showErrors, firstFieldRef }) => (
        <>
          <TextField
            label={t('widgets.schedule.eventName')}
            autoComplete="off"
            inputRef={firstFieldRef}
            value={draft.task}
            onChange={(task) => set({ task })}
            error={
              showErrors && !draft.task.trim()
                ? t('widgets.schedule.eventNameMissing')
                : undefined
            }
            anchor={tourAttr('schedule.edit-name', widget.id, widget.type)}
          />
          {event?.mode === 'timer' ? (
            <div className="grid grid-cols-2 gap-2">
              <TextField
                label={t('widgets.schedule.minutes')}
                inputMode="numeric"
                value={draft.minutes}
                onChange={(value) => set({ minutes: digits(value) })}
                anchor={tourAttr(
                  'schedule.edit-minutes',
                  widget.id,
                  widget.type
                )}
              />
              <TextField
                label={t('widgets.schedule.seconds')}
                inputMode="numeric"
                value={draft.seconds}
                onChange={(value) => set({ seconds: digits(value) })}
                anchor={tourAttr(
                  'schedule.edit-seconds',
                  widget.id,
                  widget.type
                )}
              />
            </div>
          ) : (
            <TimeRangeFields
              value={draft}
              onChange={set}
              startAnchor={tourAttr(
                'schedule.edit-start',
                widget.id,
                widget.type
              )}
              endAnchor={tourAttr('schedule.edit-end', widget.id, widget.type)}
            />
          )}
          {!event && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <Checkbox
                checked={draft.todayOnly}
                onChange={(todayOnly) => set({ todayOnly })}
                anchor={tourAttr(
                  'schedule.edit-today-only',
                  widget.id,
                  widget.type
                )}
              />
              {t('widgetSettings.schedule.todayOnly')}
            </label>
          )}
          <p className="text-xs text-slate-600">
            {t('widgets.faceEdit.shownOn', {
              days:
                event?.oneOffDate || draft.todayOnly
                  ? t('widgetSettings.schedule.todayOnly')
                  : scheduleDays,
            })}
          </p>
        </>
      )}
    </ItemEditPopover>
  );
};
