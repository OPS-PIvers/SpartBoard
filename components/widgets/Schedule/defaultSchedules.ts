import type { DailySchedule, ScheduleItem } from '@/types';

const cleanItem = ({
  done: _done,
  spawnedWidgetIds: _spawned,
  ...item
}: ScheduleItem): ScheduleItem => item;

export const toDefaultSchedules = (
  schedules: readonly DailySchedule[]
): DailySchedule[] =>
  schedules.map((schedule) => ({
    id: schedule.id === 'default' ? 'saved-default' : schedule.id,
    name: schedule.name,
    days: [...schedule.days],
    items: schedule.items.filter((item) => !item.oneOffDate).map(cleanItem),
  }));
