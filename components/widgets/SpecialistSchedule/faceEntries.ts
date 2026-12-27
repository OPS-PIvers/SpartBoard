import type {
  SpecialistScheduleConfig,
  SpecialistScheduleItem,
  SpecialistScheduleRecurringItem,
} from '@/types';
import { parseTime } from './utils';

export type FaceEntry =
  | {
      id: string;
      place: 'cycle';
      dayNumber: number;
      item: SpecialistScheduleItem;
    }
  | { id: string; place: 'recurring'; item: SpecialistScheduleRecurringItem };

type Lists = Pick<SpecialistScheduleConfig, 'cycleDays' | 'recurringItems'>;

export const cycleEntry = (
  dayNumber: number,
  item: SpecialistScheduleItem
): FaceEntry => ({
  id: `cycle-${dayNumber}-${item.id}`,
  place: 'cycle',
  dayNumber,
  item,
});

export const recurringEntry = (
  item: SpecialistScheduleRecurringItem
): FaceEntry => ({ id: `recurring-${item.id}`, place: 'recurring', item });

export const readEntries = (config: Partial<Lists>): FaceEntry[] => [
  ...(config.cycleDays ?? []).flatMap((day) =>
    day.items.map((item) => cycleEntry(day.dayNumber, item))
  ),
  ...(config.recurringItems ?? []).map(recurringEntry),
];

export const writeEntries = (
  entries: FaceEntry[],
  saved: Partial<Lists>
): Lists => {
  const itemsByDay = new Map<number, SpecialistScheduleItem[]>();
  for (const day of saved.cycleDays ?? []) itemsByDay.set(day.dayNumber, []);
  const recurringItems: SpecialistScheduleRecurringItem[] = [];
  for (const entry of entries) {
    if (entry.place === 'recurring') recurringItems.push(entry.item);
    else
      itemsByDay.set(entry.dayNumber, [
        ...(itemsByDay.get(entry.dayNumber) ?? []),
        entry.item,
      ]);
  }
  return {
    cycleDays: [...itemsByDay]
      .sort(([a], [b]) => a - b)
      .map(([dayNumber, items]) => ({
        ...saved.cycleDays?.find((day) => day.dayNumber === dayNumber),
        dayNumber,
        items: [...items].sort((a, b) =>
          a.startTime.localeCompare(b.startTime)
        ),
      })),
    recurringItems,
  };
};

export const isComplete = ({
  task,
  startTime,
}: Pick<SpecialistScheduleItem, 'task' | 'startTime'>): boolean =>
  task.trim() !== '' && parseTime(startTime) >= 0;
