import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import { ItemEditPopover } from '@/components/widgets/faceEdit/ItemEditPopover';
import { TimeRangeFields } from '@/components/widgets/faceEdit/TimeRangeFields';
import { tourAttr } from '@/config/tourAnchors';
import type { WidgetData } from '@/types';
import { isComplete, type FaceEntry } from './faceEntries';
import { parseTime } from './utils';

type Repeats = 'rotation' | 'daily' | 'weekly';

export interface ItemDraft {
  task: string;
  startTime: string;
  endTime: string;
  repeats: Repeats;
}

export const SpecialistItemPopover: React.FC<{
  widget: WidgetData;
  anchorRef: React.RefObject<HTMLElement | null>;
  entry: FaceEntry | null;
  shownOn: string;
  rotationDay: string | null;
  everyWeekday: string;
  activities: string[];
  onSave: (draft: ItemDraft) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}> = ({
  widget,
  anchorRef,
  entry,
  shownOn,
  rotationDay,
  everyWeekday,
  activities,
  onSave,
  onDelete,
  onClose,
}) => {
  const { t } = useTranslation();
  const activitiesId = useId();
  return (
    <ItemEditPopover<ItemDraft>
      label={
        entry
          ? t('widgetSettings.specialist-schedule.editItem')
          : t('widgetSettings.specialist-schedule.addItem')
      }
      anchorRef={anchorRef}
      initial={{
        task: entry?.item.task ?? '',
        startTime: entry?.item.startTime ?? '',
        endTime: entry?.item.endTime ?? '',
        repeats: rotationDay === null ? 'weekly' : 'rotation',
      }}
      isValid={isComplete}
      onSave={onSave}
      onClose={onClose}
      onDelete={entry ? () => onDelete(entry.id) : undefined}
      doneAnchor={tourAttr(
        'specialist-schedule.edit-done',
        widget.id,
        widget.type
      )}
      deleteAnchor={tourAttr(
        'specialist-schedule.edit-delete',
        widget.id,
        widget.type
      )}
    >
      {({ draft, set, showErrors, firstFieldRef }) => (
        <>
          <TextField
            label={t('widgetSettings.specialist-schedule.activity')}
            autoComplete="off"
            list={activities.length > 0 ? activitiesId : undefined}
            inputRef={firstFieldRef}
            value={draft.task}
            onChange={(task) => set({ task })}
            error={
              showErrors && !draft.task.trim()
                ? t('widgets.specialistSchedule.activityMissing')
                : undefined
            }
            anchor={tourAttr(
              'specialist-schedule.edit-activity',
              widget.id,
              widget.type
            )}
          />
          {activities.length > 0 && (
            <datalist id={activitiesId}>
              {activities.map((activity) => (
                <option key={activity} value={activity} />
              ))}
            </datalist>
          )}
          <TimeRangeFields
            value={draft}
            onChange={set}
            startError={
              showErrors && parseTime(draft.startTime) < 0
                ? t('widgets.specialistSchedule.startMissing')
                : undefined
            }
            startAnchor={tourAttr(
              'specialist-schedule.edit-start',
              widget.id,
              widget.type
            )}
            endAnchor={tourAttr(
              'specialist-schedule.edit-end',
              widget.id,
              widget.type
            )}
          />
          {entry ? (
            <p className="text-xs text-slate-600">
              {t('widgets.faceEdit.shownOn', { days: shownOn })}
            </p>
          ) : (
            <Select<Repeats>
              label={t('widgets.specialistSchedule.repeats')}
              value={draft.repeats}
              onChange={(repeats) => set({ repeats })}
              options={[
                ...(rotationDay === null
                  ? []
                  : [{ value: 'rotation' as const, label: rotationDay }]),
                {
                  value: 'daily',
                  label: t('widgetSettings.specialist-schedule.everyDay'),
                },
                { value: 'weekly', label: everyWeekday },
              ]}
              anchor={tourAttr(
                'specialist-schedule.edit-repeats',
                widget.id,
                widget.type
              )}
            />
          )}
        </>
      )}
    </ItemEditPopover>
  );
};
