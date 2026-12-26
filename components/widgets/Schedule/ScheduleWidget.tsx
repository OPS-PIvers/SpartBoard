import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
  useMemo,
  useLayoutEffect,
} from 'react';
import { useDashboard } from '@/context/useDashboard';
import { hexToRgba } from '@/utils/styles';
import {
  WidgetData,
  ScheduleItem,
  ScheduleConfig,
  ClockConfig,
  DEFAULT_GLOBAL_STYLE,
  ScheduleGlobalConfig,
} from '@/types';
import { Clock } from 'lucide-react';
import { startFreshClock } from '@/utils/timeToolClock';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { useFeaturePermissions } from '@/hooks/useFeaturePermissions';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import {
  getTodayStr,
  resolveActiveSchedule,
  parseScheduleTime,
  computeEffectiveTimes,
  computeFocusIndex,
  getItemDurationSeconds,
  scheduleSize,
} from '@/components/widgets/Schedule/utils';
import { useScheduleFaceEdit } from '@/components/widgets/Schedule/useScheduleFaceEdit';
import { ScheduleRow } from '@/components/widgets/Schedule/components/ScheduleRow';
import { resolveTextPresetMultiplier } from '@/config/widgetAppearance';

const GAP_STYLE = scheduleSize(2, 10);

export const ScheduleWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget, activeDashboard, addWidget, addToast } = useDashboard();
  const buildingId = useWidgetBuildingId(widget);
  const { subscribeToPermission } = useFeaturePermissions();
  const globalStyle = activeDashboard?.globalStyle ?? DEFAULT_GLOBAL_STYLE;
  const config = widget.config as ScheduleConfig;
  const lines = config.rowStyle === 'lines';
  const { schedules = [], items: legacyItems = [] } = config;

  const [nowSeconds, setNowSeconds] = useState(() => {
    const n = new Date();
    return n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds();
  });
  useEffect(() => {
    const id = setInterval(() => {
      const n = new Date();
      setNowSeconds(n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const currentDay = new Date(
    new Date().setHours(0, 0, 0, 0) + nowSeconds * 1000
  ).getDay();

  const resolved = useMemo(
    () => resolveActiveSchedule(schedules, legacyItems, currentDay),
    [schedules, legacyItems, currentDay]
  );
  const activeSchedule = resolved?.schedule ?? null;

  const todayDateStr = getTodayStr();
  const face = useScheduleFaceEdit(widget, resolved);

  const scheduleItems = useMemo(
    () => activeSchedule?.items ?? [],
    [activeSchedule]
  );

  const displayItems = useMemo(
    () =>
      scheduleItems.filter(
        (item) => !item.oneOffDate || item.oneOffDate === todayDateStr
      ),
    [scheduleItems, todayDateStr]
  );
  const isBuildingSyncEnabled = config.isBuildingSyncEnabled ?? true;

  const {
    fontFamily = 'global',
    autoProgress = false,
    autoScroll = false,
    cardOpacity = 1,
    cardColor = '#ffffff',
    textSizePreset,
    fontColor = '#334155',
    expandActiveItem = true,
  } = config;

  const textScale = resolveTextPresetMultiplier(textSizePreset, 1);

  useEffect(() => {
    return subscribeToPermission('schedule', (perm) => {
      if (perm?.config) {
        const gConfig = perm.config as unknown as ScheduleGlobalConfig;

        if (
          isBuildingSyncEnabled &&
          schedules.length === 0 &&
          legacyItems.length === 0 &&
          buildingId &&
          config.lastSyncedBuildingId !== buildingId
        ) {
          const defaults = gConfig.buildingDefaults?.[buildingId];
          if (defaults && defaults.items?.length > 0) {
            updateWidget(widget.id, {
              config: {
                ...config,
                items: defaults.items,
                lastSyncedBuildingId: buildingId,
              },
            });
          }
        }
      }
    });
  }, [
    subscribeToPermission,
    isBuildingSyncEnabled,
    schedules.length,
    legacyItems.length,
    buildingId,
    config,
    widget.id,
    updateWidget,
  ]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const effectiveTimes = useMemo(
    () => computeEffectiveTimes(displayItems),
    [displayItems]
  );

  const activeIndex = useMemo(() => {
    if (displayItems.length === 0) return -1;

    let bestIndex = -1;
    let bestStart = -1;

    for (let i = 0; i < displayItems.length; i++) {
      const eff = effectiveTimes[i];
      if (!eff || eff.isIdle) continue;
      if (eff.startSec === -1 || nowSeconds < eff.startSec) continue;

      const isActive = eff.endSec === -1 ? true : nowSeconds < eff.endSec;
      if (isActive) {
        if (bestIndex === -1 || eff.startSec > bestStart) {
          bestIndex = i;
          bestStart = eff.startSec;
        }
      }
    }

    return bestIndex;
  }, [displayItems, effectiveTimes, nowSeconds]);

  const focusIndex = useMemo(
    () =>
      expandActiveItem ? computeFocusIndex(displayItems, activeIndex) : -1,
    [expandActiveItem, displayItems, activeIndex]
  );

  useLayoutEffect(() => {
    if (!autoScroll || !scrollContainerRef.current) return;

    const anchorIndex = focusIndex >= 0 ? focusIndex : activeIndex;
    if (anchorIndex < 0) return;

    const el = scrollContainerRef.current;

    const targetIndex = Math.max(0, anchorIndex - 1);
    const targetRow = el.children[targetIndex] as HTMLElement;
    if (!targetRow) return;

    el.scrollTo?.({ top: targetRow.offsetTop, behavior: 'smooth' });
  }, [activeIndex, focusIndex, autoScroll, displayItems.length]);

  const clockWidget = useMemo(
    () => activeDashboard?.widgets?.find((w) => w.type === 'clock') ?? null,
    [activeDashboard?.widgets]
  );
  const format24 =
    (clockWidget?.config as ClockConfig | undefined)?.format24 ?? false;

  const configRef = useRef(config);
  const itemsRef = useRef(displayItems);
  const scheduleItemsRef = useRef(scheduleItems);
  const widgetRef = useRef(widget);

  useEffect(() => {
    configRef.current = config;
    itemsRef.current = displayItems;
    scheduleItemsRef.current = scheduleItems;
    widgetRef.current = widget;
  }, [config, displayItems, scheduleItems, widget]);

  const toggle = useCallback(
    (idx: number) => {
      const targetItem = itemsRef.current[idx];
      if (!targetItem) return;

      const currentConfig = configRef.current;
      const { schedules = [], items: legacyItems = [] } = currentConfig;

      const active = resolveActiveSchedule(
        schedules,
        legacyItems,
        new Date().getDay()
      );
      if (!active) return;

      const applyToggle = (existingItems: ScheduleItem[]): ScheduleItem[] => {
        if (targetItem.id) {
          return existingItems.map((item) =>
            item.id === targetItem.id ? { ...item, done: !item.done } : item
          );
        }
        const copy = [...existingItems];
        if (copy[idx]) copy[idx] = { ...copy[idx], done: !copy[idx].done };
        return copy;
      };

      if (active.isLegacy) {
        updateWidget(widget.id, {
          config: {
            ...currentConfig,
            items: applyToggle(legacyItems),
          },
        });
      } else {
        const newSchedules = schedules.map((s) =>
          s.id === active.schedule.id
            ? { ...s, items: applyToggle(s.items) }
            : s
        );
        updateWidget(widget.id, {
          config: {
            ...currentConfig,
            schedules: newSchedules,
          },
        });
      }
    },
    [updateWidget, widget.id]
  );

  const handleStartTimer = useCallback(
    (item: ScheduleItem) => {
      let remainingSeconds: number;
      let isIdleTimerLaunch = false;
      if (item.mode === 'timer') {
        remainingSeconds = getItemDurationSeconds(item);
        if (remainingSeconds <= 0) {
          addToast(
            'This event has no duration set — edit it to add one.',
            'info'
          );
          return;
        }
        const itemIdx = displayItems.indexOf(item);
        const eff = itemIdx !== -1 ? effectiveTimes[itemIdx] : undefined;
        isIdleTimerLaunch = !!eff?.isIdle;
      } else {
        if (!item.endTime) return;
        const endMinutes = parseScheduleTime(item.endTime);
        if (endMinutes < 0) return;
        const now = new Date();
        const nowSec =
          now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
        remainingSeconds = Math.max(0, endMinutes * 60 - nowSec);
        if (remainingSeconds <= 0) {
          addToast('This event has already ended.', 'info');
          return;
        }
      }
      const spawnNow = Date.now();

      addWidget('time-tool', {
        x: widget.x + widget.w + 20,
        y: widget.y,
        config: {
          ...startFreshClock(remainingSeconds, spawnNow),
          visualType: 'digital',
          selectedSound: 'Gong',
        },
      });

      if (isIdleTimerLaunch && !item.done) {
        const idx = displayItems.indexOf(item);
        if (idx !== -1) toggle(idx);
      }
    },
    [
      addWidget,
      addToast,
      toggle,
      displayItems,
      effectiveTimes,
      widget.x,
      widget.y,
      widget.w,
    ]
  );

  const launchedItemsRef = useRef<Set<string>>(new Set());

  const effectiveTimesRef = useRef(effectiveTimes);
  useEffect(() => {
    effectiveTimesRef.current = effectiveTimes;
  }, [effectiveTimes]);

  useEffect(() => {
    const checkAutoLaunch = () => {
      const now = new Date();
      const nowSec =
        now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
      const today = getTodayStr();
      const currentItems = itemsRef.current;
      const currentEffective = effectiveTimesRef.current;
      const w = widgetRef.current;

      for (const key of [...launchedItemsRef.current]) {
        if (!key.endsWith(today)) launchedItemsRef.current.delete(key);
      }

      const launchedToday = Object.fromEntries(
        Object.entries((w.config as ScheduleConfig).autoLaunched ?? {}).filter(
          ([, day]) => day === today
        )
      );

      currentItems.forEach((item, index) => {
        if (!item.linkedWidgets || item.linkedWidgets.length === 0) return;

        const baseKey =
          item.id ?? `${item.task}-${item.startTime ?? item.time}`;
        const itemKey = `${baseKey}-${today}`;
        if (launchedItemsRef.current.has(itemKey)) return;
        if (launchedToday[baseKey]) return;

        const eff = currentEffective[index];
        if (!eff || eff.isIdle) return;
        if (eff.startSec === -1 || nowSec < eff.startSec) return;
        if (eff.endSec !== -1 && nowSec >= eff.endSec) return;

        launchedItemsRef.current.add(itemKey);
        launchedToday[baseKey] = today;
        updateWidget(
          w.id,
          { config: { autoLaunched: { ...launchedToday } } },
          { skipHistory: true }
        );
        item.linkedWidgets.forEach((widgetType, idx) => {
          addWidget(widgetType, {
            x: w.x + w.w + 20 + idx * 20,
            y: w.y + idx * 20,
          });
        });
      });
    };

    const interval = setInterval(checkAutoLaunch, 10000);
    checkAutoLaunch();
    return () => clearInterval(interval);
  }, [addWidget, updateWidget]);

  useEffect(() => {
    if (!autoProgress) return;

    const checkTime = () => {
      const now = new Date();
      const nowSec =
        now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
      const nowMinutes = Math.floor(nowSec / 60);
      const currentDisplayItems = itemsRef.current;
      const currentScheduleItems = scheduleItemsRef.current;
      const currentConfig = configRef.current;
      const currentEffective = effectiveTimesRef.current;

      let changed = false;
      const newDisplayItems = currentDisplayItems.map((item, index) => {
        let isDone = false;

        const eff = currentEffective[index];
        if (eff && !eff.isIdle && eff.endSec !== -1) {
          if (nowSec >= eff.endSec) isDone = true;
        } else if (index < currentDisplayItems.length - 1) {
          const nextItem = currentDisplayItems[index + 1];
          const nextMin = parseScheduleTime(
            nextItem.startTime ?? nextItem.time
          );
          if (nextMin !== -1 && nowMinutes >= nextMin) isDone = true;
        } else {
          const myTime = parseScheduleTime(item.startTime ?? item.time);
          if (myTime !== -1 && nowMinutes >= myTime + 60) isDone = true;
        }

        if (item.done !== isDone) {
          changed = true;
          return { ...item, done: isDone };
        }
        return item;
      });

      if (!changed) return;

      const updatedById = new Map(
        newDisplayItems
          .filter((i): i is ScheduleItem & { id: string } => !!i.id)
          .map((i) => [i.id, i])
      );
      const allHaveIds = currentScheduleItems.every((i) => !!i.id);
      const newItems: ScheduleItem[] = allHaveIds
        ? currentScheduleItems.map((item) =>
            item.id ? (updatedById.get(item.id) ?? item) : item
          )
        : newDisplayItems;

      const { schedules = [], items: legacyItems = [] } = currentConfig;
      const active = resolveActiveSchedule(
        schedules,
        legacyItems,
        now.getDay()
      );

      if (!active) return;

      if (active.isLegacy) {
        updateWidget(
          widget.id,
          { config: { ...currentConfig, items: newItems } },
          { skipHistory: true }
        );
      } else {
        const newSchedules = schedules.map((s) =>
          s.id === active.schedule.id ? { ...s, items: newItems } : s
        );
        updateWidget(
          widget.id,
          {
            config: {
              ...currentConfig,
              schedules: newSchedules,
            },
          },
          { skipHistory: true }
        );
      }
    };

    const interval = setInterval(checkTime, 10000);
    checkTime();
    return () => clearInterval(interval);
  }, [autoProgress, widget.id, updateWidget]);

  const getFontClass = () => {
    if (fontFamily === 'global') return `font-${globalStyle.fontFamily}`;
    if (fontFamily.startsWith('font-')) return fontFamily;
    return `font-${fontFamily}`;
  };

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          className={`h-full w-full flex flex-col overflow-hidden ${getFontClass()}`}
          style={{ padding: scheduleSize(2.5, 12) }}
        >
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto no-scrollbar flex flex-col min-h-0 snap-y snap-mandatory"
            style={{
              gap: lines ? 0 : GAP_STYLE,
              ...(lines
                ? {
                    backgroundColor: hexToRgba(cardColor, cardOpacity),
                    borderRadius: scheduleSize(3, 12),
                  }
                : {}),
              scrollbarWidth: 'none',
              msOverflowStyle: 'none',
            }}
          >
            {displayItems.map((item: ScheduleItem, i: number) => {
              const eff = effectiveTimes[i] ?? {
                startSec: -1,
                endSec: -1,
                isIdle: true,
              };
              return (
                <ScheduleRow
                  key={item.id ?? `${item.task}-${item.startTime ?? item.time}`}
                  index={i}
                  item={item}
                  onToggle={toggle}
                  onStartTimer={handleStartTimer}
                  cardOpacity={cardOpacity}
                  cardColor={cardColor}
                  format24={format24}
                  nowSeconds={nowSeconds}
                  isActive={i === activeIndex}
                  effectiveStartSec={eff.startSec}
                  effectiveEndSec={eff.endSec}
                  isIdle={eff.isIdle}
                  durationSeconds={getItemDurationSeconds(item)}
                  isExpanded={i === focusIndex}
                  textScale={textScale}
                  fontColor={fontColor}
                  lines={lines}
                  editId={face.editIdFor(item)}
                  onEdit={face.onEdit}
                />
              );
            })}
            {displayItems.length === 0 && (
              <ScaledEmptyState
                icon={Clock}
                title="No schedule yet"
                subtitle={
                  face.addButton
                    ? undefined
                    : 'Open settings to add schedule items.'
                }
                action={face.addButton}
                iconClassName="text-slate-400"
                titleClassName="text-slate-600"
                subtitleClassName="text-slate-500"
                iconSize="min(64px, 18cqmin)"
                titleSize="min(20px, 7cqmin)"
                subtitleSize="min(16px, 6cqmin)"
              />
            )}
          </div>
          {face.layer}
        </div>
      }
    />
  );
};
