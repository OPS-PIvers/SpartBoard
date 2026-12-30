import React, {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  Suspense,
} from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { X, Bell, Lock } from 'lucide-react';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { Announcement, WidgetData, WidgetConfig } from '@/types';
import { WIDGET_COMPONENTS } from '@/components/widgets/WidgetRegistry';
import { useWindowSize } from '@/hooks/useWindowSize';
import { Z_INDEX } from '@/config/zIndex';
import {
  isWithinActiveWindow,
  timeToMinutes,
} from '@/utils/announcementWindow';
import { Spinner } from '@/components/common/Spinner';

const DISMISSALS_KEY = 'spart_announcement_dismissals';
const SCHEDULE_CHECK_INTERVAL_MS = 30_000;
const PAGE_OPENED_AT = Date.now();

type DismissalRecord = Record<string, number>;

function getDismissals(): DismissalRecord {
  try {
    const raw = localStorage.getItem(DISMISSALS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as DismissalRecord;
  } catch {
    return {};
  }
}

function saveDismissal(epochKey: string) {
  const record = getDismissals();
  record[epochKey] = Date.now();
  try {
    localStorage.setItem(DISMISSALS_KEY, JSON.stringify(record));
  } catch {
    // localStorage full – not critical
  }
}

function isDismissed(a: Announcement): boolean {
  if (!a.activatedAt) return false;
  const key = `${a.id}_${a.activatedAt}`;
  const record = getDismissals();
  return !!record[key];
}

function currentMinutes(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function isScheduledDismissalPast(a: {
  dismissalType: string;
  scheduledDismissalTime?: string;
}): boolean {
  if (a.dismissalType !== 'scheduled' || !a.scheduledDismissalTime)
    return false;
  return currentMinutes() >= timeToMinutes(a.scheduledDismissalTime);
}

const WidgetLoadingFallback: React.FC = () => (
  <div className="flex items-center justify-center h-full w-full text-slate-400">
    <Spinner size="ml" tone="brand" />
  </div>
);

const AnnouncementWidgetContent: React.FC<{ announcement: Announcement }> = ({
  announcement,
}) => {
  const { width, height } = useWindowSize(announcement.maximized);

  const WidgetComponent = WIDGET_COMPONENTS[announcement.widgetType];

  const injectedConfig: WidgetConfig =
    announcement.widgetType === 'poll'
      ? {
          ...announcement.widgetConfig,
          _announcementId: announcement.id,
        }
      : announcement.widgetConfig;

  const fakeWidget: WidgetData = {
    id: `announcement-${announcement.id}`,
    type: announcement.widgetType,
    x: 0,
    y: 0,
    w: announcement.maximized ? width : announcement.widgetSize.w,
    h: announcement.maximized ? height : announcement.widgetSize.h,
    z: Z_INDEX.announcementMaximized,
    flipped: false,
    minimized: false,
    maximized: announcement.maximized,
    config: injectedConfig,
  };

  if (!WidgetComponent) {
    return (
      <div className="flex items-center justify-center h-full text-slate-400 text-sm">
        Widget type &quot;{announcement.widgetType}&quot; is not renderable.
      </div>
    );
  }

  return (
    <div className="h-full w-full" style={{ containerType: 'size' }}>
      <Suspense fallback={<WidgetLoadingFallback />}>
        <WidgetComponent widget={fakeWidget} />
      </Suspense>
    </div>
  );
};

const AnnouncementWindow: React.FC<{
  announcement: Announcement;
  onDismiss: (id: string, activatedAt: number | null) => void;
}> = ({ announcement, onDismiss }) => {
  const isDuration = announcement.dismissalType === 'duration';
  const total = announcement.dismissalDurationSeconds ?? 60;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(
    isDuration ? total : null
  );
  const [scheduledDismissed, setScheduledDismissed] = useState(false);
  const mountedAt = useRef<number>(0);

  const announcementId = announcement.id;
  const announcementActivatedAt = announcement.activatedAt;

  useEffect(() => {
    if (!isDuration) return;
    mountedAt.current = Date.now();

    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - mountedAt.current) / 1000);
      const remaining = total - elapsed;
      if (remaining <= 0) {
        clearInterval(interval);
        onDismiss(announcementId, announcementActivatedAt);
      } else {
        setSecondsLeft(remaining);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [announcementId, announcementActivatedAt, isDuration, onDismiss, total]);

  const dismissalType = announcement.dismissalType;
  const scheduledDismissalTime = announcement.scheduledDismissalTime;
  useEffect(() => {
    if (dismissalType !== 'scheduled') return;

    const check = () => {
      if (isScheduledDismissalPast({ dismissalType, scheduledDismissalTime })) {
        setScheduledDismissed(true);
        onDismiss(announcementId, announcementActivatedAt);
      }
    };

    check();
    const interval = setInterval(check, SCHEDULE_CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [
    dismissalType,
    scheduledDismissalTime,
    announcementId,
    announcementActivatedAt,
    onDismiss,
  ]);

  if (scheduledDismissed) return null;

  const isMaximized = announcement.maximized;

  const containerStyle: React.CSSProperties = {
    position: 'relative',
    width: announcement.widgetSize.w,
    height: announcement.widgetSize.h + 48, // + header
    flexShrink: 0,
  };

  const headerStyle: React.CSSProperties = {
    height: 48,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 12px',
    background: 'rgba(15,23,42,0.85)',
    backdropFilter: 'blur(8px)',
    borderBottom: '1px solid rgba(255,255,255,0.1)',
    flexShrink: 0,
  };

  const contentHeight = isMaximized
    ? 'calc(100% - 48px)'
    : announcement.widgetSize.h;

  const headingId = `announcement-heading-${announcement.id}`;

  return (
    <div
      className={`rounded-2xl overflow-hidden shadow-2xl border border-white/20 flex flex-col ${
        isMaximized ? 'fixed inset-0 rounded-none z-announcement-maximized' : ''
      }`}
      style={isMaximized ? undefined : containerStyle}
      role="dialog"
      aria-modal={isMaximized ? 'true' : undefined}
      aria-labelledby={headingId}
    >
      {/* Header bar */}
      <div style={headerStyle}>
        <div className="flex items-center gap-2 text-white/90 min-w-0">
          <Bell className="w-4 h-4 shrink-0 text-yellow-400" />
          <span id={headingId} className="text-sm font-semibold truncate">
            {announcement.name}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Duration countdown chip */}
          {announcement.dismissalType === 'duration' &&
            secondsLeft !== null && (
              <span
                className="text-xs font-mono bg-white/10 text-white/80 px-2 py-0.5 rounded-full"
                aria-live="polite"
                aria-label={`Closes in ${secondsLeft} seconds`}
              >
                {secondsLeft}s
              </span>
            )}

          {/* Admin-only lock indicator */}
          {announcement.dismissalType === 'admin' && (
            <span
              title="Only an admin can close this announcement"
              className="flex items-center gap-1 text-xs text-white/50 bg-white/10 px-2 py-0.5 rounded-full"
            >
              <Lock className="w-3 h-3" aria-hidden="true" />
              Admin only
            </span>
          )}

          {/* Dismiss button (user-dismissable only) */}
          {announcement.dismissalType === 'user' && (
            <button
              onClick={() =>
                onDismiss(announcement.id, announcement.activatedAt)
              }
              aria-label={`Dismiss announcement: ${announcement.name}`}
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-white/80 bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Dismiss
            </button>
          )}
        </div>
      </div>

      {/* Widget content */}
      <div
        className={`overflow-hidden ${announcement.widgetType === 'text' ? 'bg-white' : 'bg-slate-900'}`}
        data-testid="announcement-content"
        style={{ height: contentHeight, flex: isMaximized ? '1' : undefined }}
      >
        <AnnouncementWidgetContent announcement={announcement} />
      </div>
    </div>
  );
};

export const AnnouncementOverlay: React.FC = () => {
  const { user, selectedBuildings, userTier, orgId, roleResolved } = useAuth();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => {
    const rec = getDismissals();
    return new Set(Object.keys(rec));
  });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!user) return;
    if (userTier === 'free') return;
    if (!roleResolved) return;

    const announcementsRef = collection(db, 'announcements');

    const q =
      orgId != null
        ? query(announcementsRef, where('orgId', '==', orgId))
        : query(announcementsRef, where('orgId', '==', null));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: Announcement[] = [];
        snap.forEach((d) =>
          items.push({ id: d.id, ...d.data() } as Announcement)
        );
        setAnnouncements(items);
      },
      (err) => {
        console.error('[AnnouncementOverlay] Firestore error:', err);
      }
    );
    return unsub;
    // orgId is intentionally included: when the membership snapshot delivers
    // orgId (null → 'orono'), the effect re-runs to open the org-scoped listener.
  }, [user, userTier, orgId, roleResolved]);

  useEffect(() => {
    const interval = setInterval(
      () => setNowMs(Date.now()),
      SCHEDULE_CHECK_INTERVAL_MS
    );
    return () => clearInterval(interval);
  }, []);

  const handleDismiss = useCallback(
    (id: string, activatedAt: number | null) => {
      const key = `${id}_${activatedAt}`;
      saveDismissal(key);
      setDismissed((prev) => new Set([...prev, key]));
    },
    []
  );

  const visible = useMemo(
    () =>
      announcements.filter((a) => {
        if (orgId != null && a.orgId != null && a.orgId !== orgId) return false;

        if (!isWithinActiveWindow(a, nowMs)) return false;
        if (a.showOnNextOpen && (a.activatedAt ?? 0) > PAGE_OPENED_AT)
          return false;

        const epochKey = `${a.id}_${a.activatedAt}`;
        if (dismissed.has(epochKey) || isDismissed(a)) return false;

        const hasBuildings = a.targetBuildings.length > 0;
        const hasUsers = (a.targetUsers?.length ?? 0) > 0;
        if (hasBuildings || hasUsers) {
          let matches = false;
          if (
            hasBuildings &&
            selectedBuildings.length > 0 &&
            a.targetBuildings.some((b) => selectedBuildings.includes(b))
          ) {
            matches = true;
          }
          const userEmail = user?.email;
          if (
            !matches &&
            hasUsers &&
            userEmail &&
            (a.targetUsers ?? []).some(
              (e) => e.toLowerCase() === userEmail.toLowerCase()
            )
          ) {
            matches = true;
          }
          if (!matches) return false;
        }

        return true;
      }),
    [announcements, dismissed, selectedBuildings, nowMs, user?.email, orgId]
  );

  if (userTier === 'free') return null;

  if (visible.length === 0) return null;

  const maximized = visible.filter((a) => a.maximized);
  const windowed = visible.filter((a) => !a.maximized);

  return (
    <>
      {/* Maximized announcements render over everything */}
      {maximized.map((a) => (
        <AnnouncementWindow
          key={`${a.id}_${a.activatedAt}`}
          announcement={a}
          onDismiss={handleDismiss}
        />
      ))}

      {/* Windowed announcements stack in the bottom-center */}
      {windowed.length > 0 && (
        <div
          className="fixed bottom-28 left-1/2 -translate-x-1/2 z-announcement-overlay flex flex-wrap justify-center gap-4 pointer-events-none"
          aria-live="polite"
        >
          {windowed.map((a) => (
            <div
              key={`${a.id}_${a.activatedAt}`}
              className="pointer-events-auto"
            >
              <AnnouncementWindow announcement={a} onDismiss={handleDismiss} />
            </div>
          ))}
        </div>
      )}
    </>
  );
};
