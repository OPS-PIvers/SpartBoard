import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FaceActionButton } from '@/components/widgets/faceEdit/FaceActionButton';
import { FloatingControls } from '@/components/widgets/faceEdit/FloatingControls';
import { useListFaceEdit } from '@/components/widgets/faceEdit/useListFaceEdit';
import {
  NEW_ITEM,
  useOpenItem,
} from '@/components/widgets/faceEdit/useOpenItem';
import { useWidgetFaceEdit } from '@/components/widgets/faceEdit/useWidgetFaceEdit';
import { tourAttr } from '@/config/tourAnchors';
import type {
  ScheduleConfig,
  ScheduleItem,
  WidgetConfig,
  WidgetData,
} from '@/types';
import { ScheduleEventPopover, type EventDraft } from './ScheduleEventPopover';
import {
  getTodayStr,
  parseScheduleTime,
  withItemIds,
  type ResolvedSchedule,
} from './utils';

type EditableItem = ScheduleItem & { id: string };

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

const LEGACY_ID = 'default';

const startOf = (item: ScheduleItem) =>
  parseScheduleTime(item.startTime ?? item.time);

const isInTimeOrder = (items: ScheduleItem[]) => {
  const starts = items.map(startOf).filter((start) => start >= 0);
  return starts.every((start, i) => i === 0 || starts[i - 1] <= start);
};

export const insertByTime = <T extends ScheduleItem>(
  items: T[],
  item: T
): T[] => {
  const start = startOf(item);
  const at =
    start >= 0 && isInTimeOrder(items)
      ? items.findIndex((other) => startOf(other) > start)
      : -1;
  return at === -1
    ? [...items, item]
    : [...items.slice(0, at), item, ...items.slice(at)];
};

export const replaceByTime = <T extends ScheduleItem & { id: string }>(
  items: T[],
  next: T
): T[] => {
  const current = items.find((item) => item.id === next.id);
  if (!current) return items;
  const others = items.filter((item) => item.id !== next.id);
  return startOf(current) !== startOf(next) &&
    startOf(next) >= 0 &&
    isInTimeOrder(items)
    ? insertByTime(others, next)
    : items.map((item) => (item.id === next.id ? next : item));
};

const applyDraft = (item: EditableItem, draft: EventDraft): EditableItem => {
  const next = { ...item, task: draft.task.trim() || item.task };
  if (item.mode === 'timer')
    return {
      ...next,
      durationSeconds:
        Number(draft.minutes) * 60 + Math.min(59, Number(draft.seconds)),
    };
  return {
    ...next,
    startTime: draft.startTime,
    endTime: draft.endTime,
    ...(item.time === undefined ? {} : { time: draft.startTime }),
  };
};

export const useScheduleFaceEdit = (
  widget: WidgetData,
  resolved: ResolvedSchedule | null
) => {
  const { t } = useTranslation();
  const { canEdit, editing } = useWidgetFaceEdit(widget);
  const { openId, anchorRef, open, close } = useOpenItem();
  const config = widget.config as ScheduleConfig;
  const schedules = config.schedules ?? [];
  const schedule = resolved?.schedule;
  const scheduleId = schedule?.id ?? LEGACY_ID;
  const hasSchedule = schedule !== undefined || schedules.length === 0;

  const items = useMemo(
    () => (schedule ? (withItemIds(schedule).items as EditableItem[]) : []),
    [schedule]
  );

  const read = (saved: WidgetConfig): EditableItem[] => {
    const { schedules: all = [], items: legacy = [] } = saved as ScheduleConfig;
    const source =
      all.length === 0
        ? { id: LEGACY_ID, name: '', days: [], items: legacy }
        : all.find((s) => s.id === scheduleId);
    return source ? (withItemIds(source).items as EditableItem[]) : [];
  };
  const write = (
    next: EditableItem[],
    saved: WidgetConfig
  ): Partial<WidgetConfig> => {
    const all = (saved as ScheduleConfig).schedules ?? [];
    const today = getTodayStr();
    const kept = next.filter(
      (item) => !item.oneOffDate || item.oneOffDate >= today
    );
    return all.length === 0
      ? { items: kept }
      : {
          schedules: all.map((s) =>
            s.id === scheduleId ? { ...s, items: kept } : s
          ),
        };
  };
  const { change, remove } = useListFaceEdit<EditableItem>({
    widgetId: widget.id,
    read,
    write,
    deletedMessage: t('widgetSettings.schedule.eventDeleted'),
  });

  const event = items.find((item) => item.id === openId) ?? null;
  const adding = openId === NEW_ITEM && hasSchedule;

  const save = (draft: EventDraft) => {
    if (event) {
      change((list) => {
        const current = list.find((item) => item.id === event.id);
        return current ? replaceByTime(list, applyDraft(current, draft)) : list;
      });
    } else if (draft.task.trim()) {
      change((list) =>
        insertByTime(
          list,
          applyDraft(
            {
              id: crypto.randomUUID(),
              task: '',
              mode: 'clock',
              linkedWidgets: [],
              ...(draft.todayOnly ? { oneOffDate: getTodayStr() } : {}),
            },
            draft
          )
        )
      );
    }
  };

  const today = getTodayStr();
  const visibleCount = items.filter(
    (item) => !item.oneOffDate || item.oneOffDate === today
  ).length;

  const addButton =
    canEdit && hasSchedule ? (
      <FaceActionButton
        label={t('widgetSettings.schedule.addEvent')}
        anchor={tourAttr('schedule.add-event', widget.id, widget.type)}
        primary={visibleCount === 0}
        onOpen={(button) => open(NEW_ITEM, button)}
      />
    ) : undefined;

  const scheduleDays =
    schedules.length > 1 && schedule && schedule.days.length > 0
      ? [...schedule.days]
          .sort((a, b) => a - b)
          .map((day) => t(`widgetSettings.schedule.${WEEKDAYS[day]}`))
          .join(', ')
      : t('widgetSettings.specialist-schedule.everyDay');

  const layer = canEdit ? (
    <>
      {addButton &&
        visibleCount > 0 &&
        !widget.maximized &&
        (editing || adding) && (
          <FloatingControls widgetId={widget.id} side="below" hug>
            {addButton}
          </FloatingControls>
        )}
      {(adding || event) && (
        <ScheduleEventPopover
          key={openId}
          widget={widget}
          anchorRef={anchorRef}
          event={event}
          scheduleDays={scheduleDays}
          onSave={save}
          onDelete={remove}
          onClose={close}
        />
      )}
    </>
  ) : null;

  const editIds = useMemo(() => {
    const ids = new Map<ScheduleItem, string>();
    schedule?.items.forEach((item, i) => ids.set(item, items[i].id));
    return ids;
  }, [schedule, items]);

  return {
    addButton,
    layer,
    editIdFor: (item: ScheduleItem) => {
      const id = editIds.get(item);
      return canEdit && (editing || (openId !== null && openId === id))
        ? id
        : undefined;
    },
    onEdit: open,
  };
};
