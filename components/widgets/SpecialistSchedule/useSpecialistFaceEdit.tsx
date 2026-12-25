import { useTranslation } from 'react-i18next';
import { EditPencil } from '@/components/widgets/faceEdit/EditPencil';
import { FaceActionButton } from '@/components/widgets/faceEdit/FaceActionButton';
import { FloatingControls } from '@/components/widgets/faceEdit/FloatingControls';
import { useListFaceEdit } from '@/components/widgets/faceEdit/useListFaceEdit';
import {
  NEW_ITEM,
  useOpenItem,
} from '@/components/widgets/faceEdit/useOpenItem';
import { useWidgetFaceEdit } from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SpecialistItemPopover, type ItemDraft } from './SpecialistItemPopover';
import type {
  SpecialistScheduleConfig,
  SpecialistScheduleItem,
  WidgetConfig,
  WidgetData,
} from '@/types';
import {
  cycleEntry,
  isComplete,
  readEntries,
  recurringEntry,
  writeEntries,
  type FaceEntry,
} from './faceEntries';

interface ShownDay {
  dayNumber: number | null;
  dayLabel: string;
  dayOfWeek: number;
  nameDay: (dayNumber: number) => string;
  activities: string[];
}

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

const read = (config: WidgetConfig) =>
  readEntries(config as SpecialistScheduleConfig);
const write = (
  entries: FaceEntry[],
  config: WidgetConfig
): Partial<WidgetConfig> =>
  writeEntries(entries, config as SpecialistScheduleConfig);

export const useSpecialistFaceEdit = (widget: WidgetData, day: ShownDay) => {
  const { t } = useTranslation();
  const { canEdit, editing } = useWidgetFaceEdit(widget);
  const { openId, anchorRef, open, close } = useOpenItem();
  const { change, add, remove } = useListFaceEdit<FaceEntry>({
    widgetId: widget.id,
    read,
    write,
    deletedMessage: t('widgets.specialistSchedule.itemDeleted'),
  });

  const entries = read(widget.config);
  const entry = entries.find((e) => e.id === openId) ?? null;
  const adding = openId === NEW_ITEM;

  const everyWeekday = (dayOfWeek: number) =>
    t('widgets.specialistSchedule.everyWeekday', {
      day: t(`widgetSettings.specialist-schedule.${WEEKDAYS[dayOfWeek]}`),
    });
  const everyDay = t('widgetSettings.specialist-schedule.everyDay');
  const shownOn = (e: FaceEntry) =>
    e.place === 'cycle'
      ? day.nameDay(e.dayNumber)
      : e.item.type === 'daily'
        ? everyDay
        : everyWeekday(e.item.dayOfWeek ?? 0);

  const save = (draft: ItemDraft) => {
    const fields = {
      startTime: draft.startTime,
      endTime: draft.endTime,
      task: draft.task.trim(),
    };
    if (entry) {
      change((list) =>
        list.map((e) =>
          e.id === entry.id
            ? ({
                ...e,
                item: {
                  ...e.item,
                  endTime: fields.endTime,
                  task: fields.task || e.item.task,
                  startTime: fields.startTime || e.item.startTime,
                },
              } as FaceEntry)
            : e
        )
      );
      return;
    }
    if (!isComplete(draft)) return;
    const item = { id: crypto.randomUUID(), ...fields };
    if (draft.repeats === 'rotation' && day.dayNumber !== null)
      add(cycleEntry(day.dayNumber, item));
    else if (draft.repeats === 'daily')
      add(recurringEntry({ ...item, type: 'daily' }));
    else
      add(
        recurringEntry({ ...item, type: 'weekly', dayOfWeek: day.dayOfWeek })
      );
  };

  const hasShownItems = entries.some((e) =>
    e.place === 'cycle'
      ? e.dayNumber === day.dayNumber
      : e.item.type === 'daily' || e.item.dayOfWeek === day.dayOfWeek
  );

  const addButton = canEdit ? (
    <FaceActionButton
      label={t('widgetSettings.specialist-schedule.addItem')}
      anchor={tourAttr('specialist-schedule.add-item', widget.id, widget.type)}
      primary={!hasShownItems}
      onOpen={(button) => open(NEW_ITEM, button)}
    />
  ) : undefined;

  const layer = canEdit ? (
    <>
      {hasShownItems && !widget.maximized && (editing || adding) && (
        <FloatingControls widgetId={widget.id} side="below" hug>
          {addButton}
        </FloatingControls>
      )}
      {(adding || entry) && (
        <SpecialistItemPopover
          key={openId}
          widget={widget}
          anchorRef={anchorRef}
          entry={entry}
          shownOn={entry ? shownOn(entry) : ''}
          rotationDay={day.dayNumber === null ? null : day.dayLabel}
          everyWeekday={everyWeekday(day.dayOfWeek)}
          activities={day.activities}
          onSave={save}
          onDelete={remove}
          onClose={close}
        />
      )}
    </>
  ) : null;

  return {
    addButton,
    layer,
    pencil: (
      item: SpecialistScheduleItem,
      hasTimer: boolean,
      isActive: boolean
    ) => {
      const shown = entries.find((e) => e.item === item);
      if (!canEdit || !shown || !(editing || openId === shown.id)) return null;
      const timerInset = `min(12px, 3cqmin) + min(28px, 7cqmin) + min(8px, 2cqmin)${isActive ? ' + min(48px, 11cqmin)' : ''}`;
      return (
        <div
          className="absolute inset-y-0 z-20 flex items-center"
          style={{
            right: hasTimer ? `calc(${timerInset} + 2px)` : 'min(8px, 2cqmin)',
          }}
        >
          <EditPencil
            label={`${t('widgetSettings.specialist-schedule.editItem')}: ${item.task}`}
            onEdit={(button) => open(shown.id, button)}
            anchor={tourFieldAttr(
              'specialist-schedule.edit-item',
              widget.type,
              shown.id
            )}
          />
        </div>
      );
    },
  };
};
