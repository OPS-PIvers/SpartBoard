import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import {
  useGlobalStyle,
  useDashboardActions,
} from '@/context/dashboardCanvasStore';
import {
  WidgetData,
  CalendarConfig,
  CalendarGlobalConfig,
  CalendarEvent,
} from '@/types';
import { Calendar as CalendarIcon, Ban, Timer } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { WidgetLayout } from '../WidgetLayout';
import { useFeaturePermissions } from '@/hooks/useFeaturePermissions';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import { useAuth } from '@/context/useAuth';
import { GoogleCalendarService } from '@/utils/googleCalendarService';
import { DEFAULT_HEADER_COLOR, GAP_STYLE } from './constants';
import { hexToRgba } from '@/utils/styles';
import { startFreshClock } from '@/utils/timeToolClock';
import { getLocalIsoDate } from '@/utils/localDate';
import { resolveTextPresetMultiplier } from '@/config/widgetAppearance';
import { useSubShareCalendar } from './useSubShareCalendar';
import { CalendarAgenda } from './CalendarAgenda';
import { dedupeEvents, toSeconds } from './agendaUtils';
import { tourTypeAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

export const CalendarWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { addWidget } = useDashboardActions();
  const buildingId = useWidgetBuildingId(widget);
  const { subscribeToPermission } = useFeaturePermissions();
  const { ensureGoogleScope } = useAuth();
  const globalStyle = useGlobalStyle();
  const config = widget.config as CalendarConfig;
  const localEvents = useMemo(() => config.events ?? [], [config.events]);
  const isBuildingSyncEnabled = config.isBuildingSyncEnabled ?? true;
  const personalIds = useMemo(
    () => config.personalCalendarIds ?? [],
    [config.personalCalendarIds]
  );

  const {
    fontFamily = 'global',
    fontColor = '#334155',
    textSizePreset,
    cardOpacity = 1,
    cardColor = '#ffffff',
  } = config;

  const [globalConfig, setGlobalConfig] = useState<CalendarGlobalConfig | null>(
    null
  );
  const [personalEvents, setPersonalEvents] = useState<CalendarEvent[]>([]);
  const [calendarToken, setCalendarToken] = useState<string | null>(null);
  const [calendarNeedsConnect, setCalendarNeedsConnect] = useState(false);
  const refusedTokenRef = useRef<string | null>(null);

  const shared = useSubShareCalendar(widget.id);
  const inShare = shared.active;

  const isCalendarConnected = calendarToken !== null;

  const calendarService = useMemo(
    () => (calendarToken ? new GoogleCalendarService(calendarToken) : null),
    [calendarToken]
  );

  const [todayMidnightMs, setTodayMidnightMs] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  });
  const [, setMinuteTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      setTodayMidnightMs(d.getTime());
      setMinuteTick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    return subscribeToPermission('calendar', (perm) => {
      if (perm?.config) {
        const gConfig = perm.config as unknown as CalendarGlobalConfig;
        setGlobalConfig(gConfig);
      }
    });
  }, [subscribeToPermission]);

  useEffect(() => {
    if (inShare || personalIds.length === 0 || calendarToken !== null) return;
    let cancelled = false;
    void (async () => {
      const token = await ensureGoogleScope('calendar.readonly');
      if (cancelled) return;
      if (token && token !== refusedTokenRef.current) {
        setCalendarToken(token);
        setCalendarNeedsConnect(false);
      } else {
        setCalendarNeedsConnect(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inShare, personalIds.length, calendarToken, ensureGoogleScope]);

  useEffect(() => {
    if (!calendarService || personalIds.length === 0) {
      return;
    }
    let cancelled = false;

    const fetchPersonal = async () => {
      try {
        const day = new Date(todayMidnightMs);
        const timeMin = new Date(
          day.getFullYear(),
          day.getMonth(),
          day.getDate()
        ).toISOString();
        const timeMax = new Date(
          day.getFullYear(),
          day.getMonth(),
          day.getDate() + 30
        ).toISOString();

        const allPromises = personalIds.map((id) =>
          calendarService.getEvents(id, timeMin, timeMax, { details: true })
        );
        const results = await Promise.all(allPromises);
        if (!cancelled) setPersonalEvents(results.flat());
      } catch (err) {
        const status = (err as { status?: number } | null)?.status;
        if ((status === 401 || status === 403) && !cancelled) {
          refusedTokenRef.current = calendarToken;
          setCalendarToken(null);
          return;
        }
        console.error('Failed to sync personal calendars:', err);
      }
    };

    void fetchPersonal();
    return () => {
      cancelled = true;
    };
  }, [calendarService, calendarToken, personalIds, todayMidnightMs]);

  const handleConnectCalendar = useCallback(async () => {
    const token = await ensureGoogleScope('calendar.readonly', {
      interactive: true,
    });
    if (token) {
      refusedTokenRef.current = null;
      setCalendarToken(token);
      setCalendarNeedsConnect(false);
    }
  }, [ensureGoogleScope]);

  const displayEvents = useMemo(() => {
    const buildingDefaults = buildingId
      ? globalConfig?.buildingDefaults?.[buildingId]
      : null;

    const proxiedEvents = isBuildingSyncEnabled
      ? (buildingDefaults?.cachedEvents ?? [])
      : [];

    const staticEvents = isBuildingSyncEnabled
      ? (buildingDefaults?.events ?? [])
      : [];

    const validatedPersonalEvents = inShare
      ? shared.events
      : isCalendarConnected && calendarService && personalIds.length > 0
        ? personalEvents
        : [];

    const combined = [
      ...localEvents,
      ...staticEvents,
      ...proxiedEvents,
      ...validatedPersonalEvents,
    ];

    const unique = dedupeEvents(combined);

    const sorted = unique.sort(
      (a, b) =>
        a.date.localeCompare(b.date) || toSeconds(a.time) - toSeconds(b.time)
    );

    const daysVisible = config.daysVisible ?? 5;
    const today = new Date(todayMidnightMs);
    const futureLimit = new Date(today);
    futureLimit.setDate(today.getDate() + daysVisible);

    const filtered = sorted.filter((event) => {
      if (event.date.match(/^\d{4}-\d{2}-\d{2}$/)) {
        const eventDate = new Date(event.date + 'T00:00:00');
        return eventDate >= today && eventDate < futureLimit;
      }
      return true;
    });

    return filtered;
  }, [
    localEvents,
    globalConfig,
    isBuildingSyncEnabled,
    buildingId,
    config.daysVisible,
    personalEvents,
    isCalendarConnected,
    calendarService,
    personalIds,
    todayMidnightMs,
    inShare,
    shared.events,
  ]);

  const isBlocked = useMemo(() => {
    if (!isBuildingSyncEnabled) return false;
    const today = getLocalIsoDate(new Date(todayMidnightMs));
    return globalConfig?.blockedDates?.includes(today);
  }, [isBuildingSyncEnabled, globalConfig, todayMidnightMs]);

  const getFontClass = () => {
    if (fontFamily === 'global') return `font-${globalStyle.fontFamily}`;
    if (fontFamily.startsWith('font-')) return fontFamily;
    return `font-${fontFamily}`;
  };

  const handleStartTimer = React.useCallback(
    (event: CalendarEvent) => {
      if (!event.time) return;

      const startSeconds = toSeconds(event.time);
      if (startSeconds < 0) return;

      const now = new Date();
      const nowSeconds =
        now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

      const remainingSeconds = Math.max(0, startSeconds - nowSeconds);
      if (remainingSeconds === 0) return;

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
    },
    [addWidget, widget.x, widget.y, widget.w]
  );

  const bgColor = hexToRgba(cardColor, cardOpacity);
  const textScale = resolveTextPresetMultiplier(textSizePreset, 1);

  if (isBlocked) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <ScaledEmptyState
            icon={Ban}
            title="Calendar Blocked"
            subtitle="A district-wide blocked date is active today."
            className="bg-rose-50/30"
            iconClassName="text-rose-400 animate-pulse"
            titleClassName="text-rose-500"
            subtitleClassName="text-rose-400 font-medium"
          />
        }
      />
    );
  }

  const todayD = new Date(todayMidnightMs);
  const today = `${todayD.getFullYear()}-${String(todayD.getMonth() + 1).padStart(2, '0')}-${String(todayD.getDate()).padStart(2, '0')}`;
  const now = new Date();
  const nowSeconds =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

  const rowHeight = `min(calc((100% - min(30px, 6cqmin)) / 4), min(120px, 22cqmin))`;

  const showConnectCalendar =
    personalIds.length > 0 && calendarNeedsConnect && !isCalendarConnected;

  if (!showConnectCalendar && displayEvents.length > 0) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <div
            className={`h-full w-full flex flex-col overflow-hidden ${getFontClass()}`}
            style={{ padding: 'min(12px, 2.5cqmin)' }}
          >
            <div
              className="flex-1 flex flex-col min-h-0 overflow-hidden"
              style={{
                backgroundColor: bgColor,
                borderRadius: 'min(12px, 2.5cqmin)',
              }}
            >
              <CalendarAgenda
                events={displayEvents}
                today={today}
                nowSeconds={nowSeconds}
                pastEvents={config.pastEvents ?? 'hide'}
                fontColor={fontColor}
                headerColor={config.headerColor ?? DEFAULT_HEADER_COLOR}
                textScale={textScale}
                onStartTimer={handleStartTimer}
              />
            </div>
          </div>
        }
      />
    );
  }

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          className={`h-full w-full flex flex-col overflow-hidden ${getFontClass()}`}
          style={{ padding: 'min(12px, 2.5cqmin)' }}
        >
          <div
            className="flex-1 overflow-y-auto no-scrollbar flex flex-col min-h-0"
            style={{
              gap: GAP_STYLE,
              scrollbarWidth: 'none',
              msOverflowStyle: 'none',
            }}
          >
            {displayEvents.map((event, idx) => {
              const isToday = event.date === today;

              let canStartTimer = false;
              if (isToday && event.time) {
                const startSeconds = toSeconds(event.time);
                if (startSeconds >= 0) {
                  canStartTimer = startSeconds > nowSeconds;
                }
              }

              return (
                <div
                  key={`${event.date}-${event.title}-${idx}`}
                  className="w-full flex flex-col rounded-xl transition-all relative overflow-hidden"
                  style={{
                    flex: `0 0 ${rowHeight}`,
                    height: rowHeight,
                    backgroundColor: bgColor,
                    padding: 'min(12px, 2.5cqmin) min(16px, 3.5cqmin)',
                    border: `1px solid ${isToday ? 'rgb(99, 102, 241)' : 'rgba(148, 163, 184, 0.25)'}`,
                    boxShadow: isToday
                      ? '0 2px 8px rgba(99, 102, 241, 0.12)'
                      : '0 1px 3px rgba(0,0,0,0.06)',
                  }}
                >
                  <div
                    className="flex flex-col min-w-0"
                    style={{ gap: 'min(4px, 1cqmin)' }}
                  >
                    <div
                      className="flex items-center min-w-0 overflow-hidden"
                      style={{ gap: 'min(6px, 1.5cqmin)' }}
                    >
                      <SectionLabel
                        as="span"
                        size="inherit"
                        weight="black"
                        tone="inherit"
                        block={false}
                        className="shrink-0"
                        style={{
                          fontSize: `calc(min(${Math.round(20 * textScale)}px, ${(4.5 * textScale).toFixed(2)}cqmin) * var(--widget-text-scale, 1))`,
                          color: isToday ? 'rgb(99, 102, 241)' : fontColor,
                        }}
                      >
                        {isToday ? 'Today' : event.date}
                      </SectionLabel>
                      {event.time && (
                        <span
                          className="font-medium min-w-0 truncate"
                          style={{
                            color: `color-mix(in srgb, ${fontColor} 75%, transparent)`,
                            fontSize: `calc(min(${Math.round(20 * textScale)}px, ${(4.5 * textScale).toFixed(2)}cqmin) * var(--widget-text-scale, 1))`,
                          }}
                        >
                          · {event.time}
                        </span>
                      )}
                      {canStartTimer && (
                        <button
                          {...tourTypeAttr('calendar.start-timer', 'calendar')}
                          onClick={() => handleStartTimer(event)}
                          className="text-slate-400 hover:text-indigo-500 transition-colors shrink-0"
                          style={{ marginLeft: 'min(4px, 1cqmin)' }}
                          title="Start countdown to event"
                        >
                          <Timer
                            style={{
                              width: 'min(14px, 3.5cqmin)',
                              height: 'min(14px, 3.5cqmin)',
                            }}
                          />
                        </button>
                      )}
                    </div>
                    <span
                      className="font-black truncate leading-tight"
                      style={{
                        fontSize: `calc(min(${Math.round(32 * textScale)}px, ${(9 * textScale).toFixed(2)}cqmin) * var(--widget-text-scale, 1))`,
                        color: isToday ? 'rgb(55, 65, 81)' : fontColor,
                      }}
                    >
                      {event.title}
                    </span>
                  </div>
                </div>
              );
            })}

            {/* Connect CTA (Path B): the teacher configured personal
                calendars but hasn't granted the calendar.readonly scope.
                Silent acquisition resolved to null, so prompt for a one-time
                consent on click (a user gesture). Takes priority over the
                generic empty state so the actionable affordance is visible. */}
            {showConnectCalendar && (
              <div className="h-full flex items-center justify-center">
                <button
                  {...tourTypeAttr('calendar.connect-google', 'calendar')}
                  type="button"
                  onClick={() => void handleConnectCalendar()}
                  className="flex flex-col items-center justify-center rounded-xl transition-colors hover:bg-white/5"
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    padding: 'min(16px, 4cqmin)',
                  }}
                >
                  <CalendarIcon
                    className="text-indigo-400"
                    style={{
                      width: 'min(40px, 14cqmin)',
                      height: 'min(40px, 14cqmin)',
                    }}
                  />
                  <span
                    className="font-black text-slate-200"
                    style={{
                      fontSize:
                        'calc(min(15px, 6cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    Connect Google Calendar
                  </span>
                  <span
                    className="text-slate-300 text-center"
                    style={{
                      fontSize:
                        'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    Grant access to sync your personal calendars.
                  </span>
                </button>
              </div>
            )}

            {!showConnectCalendar && displayEvents.length === 0 && (
              <div className="h-full flex items-center justify-center">
                <ScaledEmptyState
                  icon={CalendarIcon}
                  title="No Events"
                  subtitle={
                    isBuildingSyncEnabled
                      ? 'Nothing scheduled for the next few days.'
                      : 'Flip to manage calendar settings.'
                  }
                  className="opacity-40"
                />
              </div>
            )}
          </div>
        </div>
      }
    />
  );
};
