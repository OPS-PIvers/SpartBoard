import { DailySchedule, ScheduleItem } from '@/types';

const SCHEDULE_HEIGHT_CAP = 0.45;
const SCHEDULE_SIZE_FLOOR = 0.45;

export const scheduleSize = (coeff: number, maxPx: number): string =>
  `clamp(${(maxPx * SCHEDULE_SIZE_FLOOR).toFixed(2)}px, min(${coeff.toFixed(2)}cqw, ${(coeff * SCHEDULE_HEIGHT_CAP).toFixed(2)}cqh), ${maxPx.toFixed(2)}px)`;

export const getTodayStr = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const HH_MM = /^(\d{1,2}):(\d{2})$/;

export const parseScheduleTime = (t: string | undefined): number => {
  const match = t ? HH_MM.exec(t) : null;
  if (!match) return -1;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
};

export const parseScheduleTimeSeconds = (t: string | undefined): number => {
  const match = t ? HH_MM.exec(t) : null;
  if (!match) return -1;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 3600 + m * 60;
};

export const getItemDurationSeconds = (item: ScheduleItem): number => {
  if (
    typeof item.durationSeconds === 'number' &&
    isFinite(item.durationSeconds) &&
    item.durationSeconds > 0
  ) {
    return item.durationSeconds;
  }
  if (
    item.mode === 'timer' &&
    item.durationSeconds !== undefined &&
    (typeof item.durationSeconds !== 'number' ||
      !isFinite(item.durationSeconds) ||
      item.durationSeconds <= 0) &&
    import.meta.env.DEV
  ) {
    console.warn(
      `[Schedule] Timer item "${item.task?.trim() ? item.task : (item.id ?? '(unnamed)')}" has invalid durationSeconds:`,
      item.durationSeconds
    );
  }
  const startSec = parseScheduleTimeSeconds(item.startTime ?? item.time);
  const endSec = parseScheduleTimeSeconds(item.endTime);
  if (startSec !== -1 && endSec !== -1 && endSec > startSec) {
    return endSec - startSec;
  }
  return 0;
};

export interface EffectiveTime {
  startSec: number;
  endSec: number;
  isIdle: boolean;
}

export const computeEffectiveTimes = (
  items: ScheduleItem[]
): EffectiveTime[] => {
  const result: EffectiveTime[] = [];

  const clockStartSecByIndex: number[] = items.map((item) => {
    if (item.mode === 'timer') return -1;
    return parseScheduleTimeSeconds(item.startTime ?? item.time);
  });

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const prev: EffectiveTime | undefined = i > 0 ? result[i - 1] : undefined;

    if (item.mode === 'timer') {
      const duration = getItemDurationSeconds(item);
      if (!prev || prev.isIdle || prev.endSec === -1 || duration <= 0) {
        result[i] = { startSec: -1, endSec: -1, isIdle: true };
      } else {
        const startSec = prev.endSec;
        result[i] = {
          startSec,
          endSec: startSec + duration,
          isIdle: false,
        };
      }
      continue;
    }

    const startSec = clockStartSecByIndex[i];
    if (startSec === -1) {
      result[i] = { startSec: -1, endSec: -1, isIdle: true };
      continue;
    }
    let endSec = parseScheduleTimeSeconds(item.endTime);
    if (endSec === -1) {
      let nearest = -1;
      for (let j = 0; j < items.length; j++) {
        const s = clockStartSecByIndex[j];
        if (s > startSec && (nearest === -1 || s < nearest)) {
          nearest = s;
        }
      }
      endSec = nearest;
    }
    result[i] = {
      startSec,
      endSec,
      isIdle: false,
    };
  }

  return result;
};

export const EXPANDED_ROW_MAX_HEIGHT_CQH = 40;

export const computeFocusIndex = (
  items: ScheduleItem[],
  activeIndex: number
): number => {
  if (items.length === 0) return -1;

  if (
    activeIndex >= 0 &&
    activeIndex < items.length &&
    !items[activeIndex].done
  ) {
    return activeIndex;
  }

  return items.findIndex((item) => !item.done);
};

export const formatCountdown = (totalSeconds: number): string => {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

export const formatScheduleTime = (
  time: string | undefined,
  format24: boolean
): string => {
  if (!time || !time.includes(':')) return '';
  const [h, m] = time.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return time;
  if (format24) {
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }
  const period = h >= 12 ? 'PM' : 'AM';
  const hours12 = h % 12 || 12;
  return `${hours12}:${m.toString().padStart(2, '0')} ${period}`;
};

export interface ResolvedSchedule {
  schedule: DailySchedule;
  isLegacy: boolean;
}

export const resolveActiveSchedule = (
  schedules: DailySchedule[],
  legacyItems: ScheduleItem[],
  today: number
): ResolvedSchedule | null => {
  if (schedules.length === 0) {
    if (legacyItems.length === 0) return null;
    return {
      isLegacy: true,
      schedule: {
        id: 'default',
        name: 'Default Schedule',
        items: legacyItems,
        days: [],
      },
    };
  }

  if (schedules.length === 1) {
    return { isLegacy: false, schedule: schedules[0] };
  }

  const match = schedules.find((s) => s.days.includes(today));
  return match ? { isLegacy: false, schedule: match } : null;
};

export const withItemIds = (schedule: DailySchedule): DailySchedule =>
  schedule.items.every((item) => item.id)
    ? schedule
    : {
        ...schedule,
        items: schedule.items.map((item, index) =>
          item.id ? item : { ...item, id: `${schedule.id}-item-${index + 1}` }
        ),
      };

export interface ActiveScheduleResult {
  id: string;
  isLegacy: boolean;
}

export const getActiveScheduleId = (
  schedules: DailySchedule[],
  legacyItems: ScheduleItem[],
  today: number
): ActiveScheduleResult | null => {
  if (schedules.length === 0) {
    return legacyItems.length > 0 ? { id: 'default', isLegacy: true } : null;
  }

  if (schedules.length === 1) {
    return { id: schedules[0].id, isLegacy: false };
  }

  const match = schedules.find((s) => s.days.includes(today));
  return match ? { id: match.id, isLegacy: false } : null;
};
