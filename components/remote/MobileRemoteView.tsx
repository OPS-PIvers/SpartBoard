import React, { useRef, useState, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import { useDashboard } from '@/context/useDashboard';
import { WidgetData, WidgetType, DashboardSettings } from '@/types';
import { RemoteWidgetCard } from './RemoteWidgetCard';
import { useRemoteConnection } from './useRemoteConnection';
import { useRemoteControlSetting } from './useRemoteControlSetting';
import { PageLoader } from '@/components/common/PageLoader';

const REMOTE_SUPPORTED_TYPES: WidgetType[] = [
  'time-tool',
  'scoreboard',
  'dice',
  'random',
  'traffic',
  'clock',
  'checklist',
  'poll',
  'expectations',
  'schedule',
  'breathing',
  'music',
  'nextUp',
  'sound',
  'webcam',
  'activity-wall',
  'embed',
  'quiz',
];

const REMOTE_SKIP_TYPES: WidgetType[] = [
  'sticker',
  'stickers',
  'drawing',
  'onboarding',
  'classes', // empty config, no remote actions
];

export const MobileRemoteView: React.FC = () => {
  const { t } = useTranslation();
  const {
    activeDashboard,
    updateWidget: ctxUpdateWidget,
    updateDashboardSettings: ctxUpdateDashboardSettings,
    loadDashboard,
    dashboards,
  } = useDashboard();
  const remoteEnabled = useRemoteControlSetting();
  const {
    status: connStatus,
    lastSyncedAt: connLastSyncedAt,
    markSynced,
  } = useRemoteConnection();

  const [localWidgets, setLocalWidgets] = useState<WidgetData[] | null>(null);
  const [localSettings, setLocalSettings] = useState<
    DashboardSettings | undefined
  >(undefined);
  const [syncing, setSyncing] = useState(false);
  const [initializedDashboardId, setInitializedDashboardId] = useState<
    string | null
  >(null);

  const pendingWidgetTimers = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const pendingSettingsTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const [targetBoardId] = useState(() =>
    new URLSearchParams(window.location.search).get('boardId')
  );
  const hasTargetedBoard = useRef(false);
  const [guardTick, setGuardTick] = useState(0);

  const clearPendingWriteGuards = useCallback(() => {
    pendingWidgetTimers.current.forEach((timer) => clearTimeout(timer));
    pendingWidgetTimers.current.clear();
    if (pendingSettingsTimer.current !== null) {
      clearTimeout(pendingSettingsTimer.current);
      pendingSettingsTimer.current = null;
    }
  }, []);

  useEffect(() => clearPendingWriteGuards, [clearPendingWriteGuards]);

  useEffect(() => {
    if (!targetBoardId || hasTargetedBoard.current || dashboards.length === 0)
      return;
    if (activeDashboard?.id === targetBoardId) {
      hasTargetedBoard.current = true;
      return;
    }
    const target = dashboards.find((d) => d.id === targetBoardId);
    if (!target) return;
    hasTargetedBoard.current = true;
    loadDashboard(targetBoardId);
  }, [dashboards, activeDashboard, targetBoardId, loadDashboard]);

  if (activeDashboard && initializedDashboardId !== activeDashboard.id) {
    setInitializedDashboardId(activeDashboard.id);
    setLocalWidgets([...activeDashboard.widgets]);
    setLocalSettings(
      activeDashboard.settings ? { ...activeDashboard.settings } : undefined
    );
  }

  useEffect(() => {
    if (!activeDashboard || initializedDashboardId !== activeDashboard.id) {
      return;
    }
    const currentWidgetIds = new Set(activeDashboard.widgets.map((w) => w.id));

    setLocalWidgets((prev) => {
      if (!prev) return [...activeDashboard.widgets];
      const prevMap = new Map(prev.map((w) => [w.id, w]));
      return activeDashboard.widgets.map((fw) => {
        if (pendingWidgetTimers.current.has(fw.id)) {
          return prevMap.get(fw.id) ?? fw;
        }
        return fw;
      });
    });

    pendingWidgetTimers.current.forEach((timer, widgetId) => {
      if (!currentWidgetIds.has(widgetId)) {
        clearTimeout(timer);
        pendingWidgetTimers.current.delete(widgetId);
      }
    });

    if (pendingSettingsTimer.current === null) {
      setLocalSettings(
        activeDashboard.settings ? { ...activeDashboard.settings } : undefined
      );
    }

    markSynced();
    // guardTick forces a re-sync after a write guard expires.
  }, [activeDashboard, initializedDashboardId, markSynced, guardTick]);

  const handleSync = useCallback(() => {
    if (!activeDashboard) return;
    setSyncing(true);
    clearPendingWriteGuards();
    setLocalWidgets([...activeDashboard.widgets]);
    setLocalSettings(
      activeDashboard.settings ? { ...activeDashboard.settings } : undefined
    );
    markSynced();
    setTimeout(() => setSyncing(false), 600);
  }, [activeDashboard, clearPendingWriteGuards, markSynced]);

  const handleUpdateWidget = useCallback(
    (id: string, updates: Partial<WidgetData>) => {
      if (!remoteEnabled) return;
      const existing = pendingWidgetTimers.current.get(id);
      if (existing !== undefined) clearTimeout(existing);
      pendingWidgetTimers.current.set(
        id,
        setTimeout(() => {
          pendingWidgetTimers.current.delete(id);
          setGuardTick((n) => n + 1);
        }, 5000)
      );
      setLocalWidgets((prev) => {
        if (!prev) return prev;
        return prev.map((w) => {
          if (w.id !== id) return w;
          return {
            ...w,
            ...updates,
            config: updates.config
              ? { ...w.config, ...updates.config }
              : w.config,
          };
        });
      });
      ctxUpdateWidget(id, updates, { immediate: true });
    },
    [ctxUpdateWidget, remoteEnabled]
  );

  const handleUpdateDashboardSettings = useCallback(
    (updates: Partial<DashboardSettings>) => {
      if (!remoteEnabled) return;
      if (pendingSettingsTimer.current !== null) {
        clearTimeout(pendingSettingsTimer.current);
      }
      pendingSettingsTimer.current = setTimeout(() => {
        pendingSettingsTimer.current = null;
        setGuardTick((n) => n + 1);
      }, 5000);
      setLocalSettings((prev) => ({ ...(prev ?? {}), ...updates }));
      ctxUpdateDashboardSettings(updates, { immediate: true });
    },
    [ctxUpdateDashboardSettings, remoteEnabled]
  );

  const handleLoadDashboard = useCallback(
    (id: string) => {
      setInitializedDashboardId(null);
      setLocalWidgets(null);
      setLocalSettings(undefined);
      loadDashboard(id);
    },
    [loadDashboard]
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isBoardPickerOpen, setIsBoardPickerOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const remoteWidgets = React.useMemo(() => {
    if (!localWidgets) return [];
    return localWidgets
      .filter((w) => !REMOTE_SKIP_TYPES.includes(w.type))
      .sort((a, b) => {
        const aSupported = REMOTE_SUPPORTED_TYPES.includes(a.type) ? 0 : 1;
        const bSupported = REMOTE_SUPPORTED_TYPES.includes(b.type) ? 0 : 1;
        return aSupported - bSupported || b.z - a.z;
      });
  }, [localWidgets]);

  const scrollToIndex = useCallback(
    (index: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const safeIdx = Math.max(0, Math.min(index, remoteWidgets.length - 1));
      setCurrentIndex(safeIdx);
      el.scrollTo({ left: safeIdx * window.innerWidth, behavior: 'smooth' });
    },
    [remoteWidgets.length]
  );

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const idx = Math.round(el.scrollLeft / window.innerWidth);
    setCurrentIndex(idx);
  }, []);

  if (!activeDashboard || localWidgets === null) {
    return <PageLoader tone="dark" className="bg-slate-950" />;
  }

  if (!remoteEnabled) {
    return (
      <div className="h-screen w-screen bg-slate-950 flex flex-col items-center justify-center gap-4 p-8 text-center">
        <Smartphone className="w-12 h-12 text-white/20" />
        <p className="text-white/60 font-semibold">
          {t('remote.disabled.title')}
        </p>
        <p className="text-white/40 text-sm">{t('remote.disabled.hint')}</p>
      </div>
    );
  }

  if (remoteWidgets.length === 0) {
    return (
      <div className="h-screen w-screen bg-slate-950 flex flex-col items-center justify-center gap-4 p-8 text-center">
        <LayoutGrid className="w-12 h-12 text-white/20" />
        <p className="text-white/60 font-semibold">{t('remote.emptyBoard')}</p>
      </div>
    );
  }

  const dashboardIndex = dashboards.findIndex(
    (d) => d.id === activeDashboard.id
  );

  return (
    <div className="h-screen w-screen bg-slate-950 flex flex-col overflow-hidden select-none">
      {/* Top bar — Dashboard switcher + Sync */}
      <div
        className="flex items-center justify-between px-4 shrink-0 bg-slate-950/80 backdrop-blur-md border-b border-white/5"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 0.75rem)',
          paddingBottom: '0.5rem',
        }}
      >
        <button /* no-tour-anchor: phone remote page, never on the board */
          onClick={() => {
            if (dashboards.length > 1 && dashboardIndex > 0) {
              handleLoadDashboard(dashboards[dashboardIndex - 1].id);
              setCurrentIndex(0);
              if (scrollRef.current) scrollRef.current.scrollLeft = 0;
            }
          }}
          disabled={dashboardIndex <= 0}
          className="p-2 text-white/40 disabled:opacity-20 hover:text-white transition-colors"
          aria-label="Previous board"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center gap-0.5">
          <button /* no-tour-anchor: phone remote page, never on the board */
            type="button"
            onClick={() => setIsBoardPickerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isBoardPickerOpen}
            aria-label={t('remote.boardPicker.switch')}
            className="flex items-center gap-1 text-white font-black text-sm touch-manipulation active:scale-95 transition-transform"
          >
            <span className="truncate max-w-40">{activeDashboard.name}</span>
            <ChevronDown className="w-3.5 h-3.5 text-white/40 shrink-0" />
          </button>
          <span className="text-white/40 text-xs">Remote Control</span>
          <div className="flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                connStatus === 'connected'
                  ? 'bg-emerald-400'
                  : 'bg-amber-400 animate-pulse'
              }`}
              aria-hidden="true"
            />
            <span
              className={`text-[10px] font-semibold ${
                connStatus === 'connected'
                  ? 'text-emerald-300/80'
                  : 'text-amber-300/80'
              }`}
            >
              {connStatus === 'connected'
                ? t('remote.status.connected')
                : t('remote.status.reconnecting')}
            </span>
            {connLastSyncedAt !== null && (
              <span className="text-white/30 text-[10px]">· live</span>
            )}
          </div>
        </div>

        {/* Sync button — manually pull the latest board state from Firestore */}
        <button /* no-tour-anchor: phone remote page, never on the board */
          onClick={handleSync}
          disabled={syncing}
          className="p-2 text-white/40 hover:text-white transition-colors disabled:opacity-40"
          aria-label="Sync board state"
          title="Sync — pull latest board state from the desktop"
        >
          <RefreshCw
            className={`w-5 h-5 ${syncing ? 'animate-spin text-blue-400' : ''}`}
          />
        </button>

        <button /* no-tour-anchor: phone remote page, never on the board */
          onClick={() => {
            if (
              dashboards.length > 1 &&
              dashboardIndex < dashboards.length - 1
            ) {
              handleLoadDashboard(dashboards[dashboardIndex + 1].id);
              setCurrentIndex(0);
              if (scrollRef.current) scrollRef.current.scrollLeft = 0;
            }
          }}
          disabled={dashboardIndex >= dashboards.length - 1}
          className="p-2 text-white/40 disabled:opacity-20 hover:text-white transition-colors"
          aria-label="Next board"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Swipeable Widget Carousel */}
      <div
        ref={scrollRef}
        className="flex-1 flex overflow-x-auto overflow-y-hidden"
        style={{
          scrollSnapType: 'x mandatory',
          scrollBehavior: 'smooth',
          WebkitOverflowScrolling: 'touch',
          msOverflowStyle: 'none',
          scrollbarWidth: 'none',
        }}
        onScroll={handleScroll}
      >
        {remoteWidgets.map((widget) => (
          <RemoteWidgetCard
            key={widget.id}
            widget={widget}
            dashboardSettings={localSettings}
            updateWidget={handleUpdateWidget}
            updateDashboardSettings={handleUpdateDashboardSettings}
          />
        ))}
      </div>

      {/* Bottom pagination dots */}
      {remoteWidgets.length > 1 && (
        <div
          className="flex items-center justify-center gap-1.5 shrink-0"
          style={{
            paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 0.75rem)',
            paddingTop: '0.5rem',
          }}
        >
          {remoteWidgets.map((_, i) => (
            <button /* no-tour-anchor: phone remote page, never on the board */
              key={i}
              onClick={() => scrollToIndex(i)}
              aria-pressed={i === currentIndex}
              className={`rounded-full transition-all ${
                i === currentIndex
                  ? 'bg-blue-400 w-5 h-2'
                  : 'bg-white/20 w-2 h-2 hover:bg-white/40'
              }`}
              aria-label={`Go to widget ${i + 1}`}
            />
          ))}
        </div>
      )}

      {/* Board picker overlay — jump directly to any board */}
      {isBoardPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs"
          onClick={() => setIsBoardPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-label={t('remote.boardPicker.title')}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-slate-900 border-t border-white/10 rounded-t-2xl flex flex-col max-h-[70vh]"
            style={{
              paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 0.75rem)',
            }}
          >
            <div className="flex items-center justify-between px-4 py-3 shrink-0 border-b border-white/5">
              <span className="text-white font-black text-sm">
                {t('remote.boardPicker.title')}
              </span>
              <button /* no-tour-anchor: phone remote page, never on the board */
                type="button"
                onClick={() => setIsBoardPickerOpen(false)}
                aria-label={t('remote.boardPicker.close')}
                className="p-2 -mr-2 text-white/40 hover:text-white touch-manipulation active:scale-95 transition-transform"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-2 flex flex-col gap-1">
              {dashboards.map((board) => {
                const isActive = board.id === activeDashboard.id;
                return (
                  <button /* no-tour-anchor: phone remote page, never on the board */
                    key={board.id}
                    type="button"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => {
                      handleLoadDashboard(board.id);
                      setCurrentIndex(0);
                      if (scrollRef.current) scrollRef.current.scrollLeft = 0;
                      setIsBoardPickerOpen(false);
                    }}
                    className={`flex items-center justify-between gap-3 min-h-12 px-4 rounded-2xl text-left touch-manipulation active:scale-95 transition-all ${
                      isActive
                        ? 'bg-blue-500/20 text-white'
                        : 'text-white/70 hover:bg-white/5'
                    }`}
                  >
                    <span className="font-semibold text-sm truncate">
                      {board.name}
                    </span>
                    {isActive && (
                      <Check className="w-5 h-5 text-blue-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
