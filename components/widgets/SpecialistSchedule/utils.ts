import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import type {
  SpecialistScheduleBuildingConfig,
  SpecialistScheduleConfig,
  SpecialistScheduleGlobalConfig,
  SpecialistScheduleItem,
  SpecialistScheduleRotationMode,
  SpecialistScheduleRotationBlock,
} from '@/types';

export const resolveBuildingConfig = (
  globalConfig: SpecialistScheduleGlobalConfig | undefined,
  buildingId: string | undefined
): SpecialistScheduleBuildingConfig | undefined =>
  canonicalizeBuildingKeyedRecord(globalConfig?.buildingDefaults ?? {})[
    canonicalBuildingId(buildingId ?? 'schumann')
  ];

export const parseTime = (t: string | undefined): number => {
  const match = t ? /^(\d{1,2}):(\d{2})$/.exec(t) : null;
  if (!match) return -1;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return -1;
  return h * 60 + m;
};

export const computeIsPast = (
  endTime: string | undefined,
  startTime: string | undefined,
  isActive: boolean,
  nowMinutes: number
): boolean => {
  if (isActive) return false;
  const effective =
    endTime !== undefined && endTime !== '' ? endTime : startTime;
  const effectiveMinutes = parseTime(effective);
  if (effectiveMinutes < 0) return false;
  return effectiveMinutes < nowMinutes;
};

export interface RotationConfigInput {
  cycleLength: number;
  rotationMode?: SpecialistScheduleRotationMode;
  startDate?: string;
  schoolDays?: string[];
  blocks?: SpecialistScheduleRotationBlock[];
}

export const MIN_CYCLE_LENGTH = 1;
export const MAX_CYCLE_LENGTH = 30;

export const clampCycleLength = (value: number): number => {
  if (!Number.isFinite(value)) return 6;
  return Math.min(
    MAX_CYCLE_LENGTH,
    Math.max(MIN_CYCLE_LENGTH, Math.round(value))
  );
};

export const resolveRotationMode = (
  config: Pick<RotationConfigInput, 'cycleLength' | 'rotationMode'>
): SpecialistScheduleRotationMode =>
  config.rotationMode ?? (config.cycleLength === 10 ? 'blocks' : 'calendar');

export const padBlocks = (
  blocks: SpecialistScheduleRotationBlock[] | undefined,
  length: number
): SpecialistScheduleRotationBlock[] =>
  normalizeBlocks(blocks, Math.max(length, blocks?.length ?? 0));

export const trimBuildingBlocks = <
  T extends RotationConfigInput & { cycleLength: number },
>(
  buildingDefaults: Record<string, T>
): Record<string, T> =>
  Object.fromEntries(
    Object.entries(buildingDefaults).map(([id, b]) => [
      id,
      resolveRotationMode(b) === 'blocks'
        ? { ...b, blocks: normalizeBlocks(b.blocks, b.cycleLength) }
        : b,
    ])
  );

export const normalizeBlocks = (
  blocks: SpecialistScheduleRotationBlock[] | undefined,
  length: number
): SpecialistScheduleRotationBlock[] =>
  Array.from({ length }, (_, i) => ({
    dayNumber: i + 1,
    startDate: blocks?.[i]?.startDate ?? '',
    endDate: blocks?.[i]?.endDate ?? '',
  }));

export const rotationSchoolDays = (
  schoolDays: string[] | undefined,
  startDate: string | undefined
): string[] => {
  const anchored =
    startDate !== undefined && startDate !== ''
      ? (schoolDays ?? []).filter((d) => d >= startDate)
      : (schoolDays ?? []);
  return Array.from(new Set(anchored)).sort();
};

export const countPreStartSchoolDays = (
  schoolDays: string[] | undefined,
  startDate: string | undefined
): number => {
  if (startDate === undefined || startDate === '') return 0;
  return Array.from(new Set(schoolDays ?? [])).filter((d) => d < startDate)
    .length;
};

export const resolveRotationDayNumber = (
  config: RotationConfigInput,
  dateStr: string
): number | null => {
  const { cycleLength, startDate, schoolDays, blocks } = config;

  if (resolveRotationMode(config) === 'blocks') {
    const activeBlock = (blocks ?? []).find(
      (b) =>
        b.startDate !== '' &&
        b.endDate !== '' &&
        dateStr >= b.startDate &&
        dateStr <= b.endDate
    );
    return activeBlock ? activeBlock.dayNumber : null;
  }

  if (!Number.isFinite(cycleLength) || cycleLength < 1) return null;

  const days = rotationSchoolDays(schoolDays, startDate);
  const index = days.indexOf(dateStr);
  if (index === -1) return null;

  return (index % cycleLength) + 1;
};

export const formatRotationDayLabel = (
  dayNumber: number,
  customDayNames: Record<number, string> | undefined,
  dayLabel: string | undefined
): string => {
  const custom = customDayNames?.[dayNumber]?.trim();
  if (custom !== undefined && custom !== '') return custom;
  const label = dayLabel !== undefined && dayLabel !== '' ? dayLabel : 'Day';
  return `${label} ${dayNumber}`;
};

export const mergeSpecialistItems = (
  config: Pick<SpecialistScheduleConfig, 'cycleDays' | 'recurringItems'>,
  rotationDayNumber: number | null,
  dayOfWeek: number
): SpecialistScheduleItem[] => {
  const recurring = config.recurringItems ?? [];
  const rotation =
    rotationDayNumber === null
      ? []
      : ((config.cycleDays ?? []).find((d) => d.dayNumber === rotationDayNumber)
          ?.items ?? []);
  const merged = [
    ...rotation,
    ...recurring.filter((ri) => ri.type === 'daily'),
    ...recurring.filter(
      (ri) => ri.type === 'weekly' && ri.dayOfWeek === dayOfWeek
    ),
  ];
  return merged.sort((a, b) => parseTime(a.startTime) - parseTime(b.startTime));
};

const localDateStr = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const specialistItemsForDate = (
  config: Pick<SpecialistScheduleConfig, 'cycleDays' | 'recurringItems'>,
  building: SpecialistScheduleBuildingConfig | undefined,
  date: Date
): SpecialistScheduleItem[] => {
  const rotationDay = building
    ? resolveRotationDayNumber(building, localDateStr(date))
    : null;
  return mergeSpecialistItems(config, rotationDay, date.getDay());
};
