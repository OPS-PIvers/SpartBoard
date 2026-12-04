// One working widget on grader fixtures, alone in a page a Playground Frame loads in an iframe (UI_PLAYGROUND.md D24 to D26).

import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  disableNetwork,
  doc,
  getDoc,
  waitForPendingWrites,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db, isAuthBypass } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import { DashboardContext } from '@/context/DashboardContextValue';
import { DialogProvider } from '@/context/DialogContext';
import { DialogContainer } from '@/components/common/DialogContainer';
import { ToastContainer } from '@/components/common/ToastContainer';
import { WidgetRenderer } from '@/components/widgets/WidgetRenderer';
import { SettingsDrawerHost } from '@/components/settings/SettingsDrawerHost';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import {
  DEFAULT_GLOBAL_STYLE,
  type Dashboard,
  type GlobalStyle,
  type LiveSession,
  type Toast,
  type WidgetData,
} from '@/types';
import {
  UNSUPPORTED_FIXTURES,
  WIDGET_FIXTURES,
} from '@/components/dev/widgetGrader/fixtures';
import {
  buildHarnessAuth,
  buildHarnessDashboard,
} from '@/components/dev/widgetGrader/harnessContexts';
import { seedFirestoreDocs } from '@/components/dev/widgetGrader/harnessSeed';
import { WIDGET_STUBS } from '@/components/dev/widgetGrader/stubs';
import { BLOCKED_MESSAGE, installNetworkGuard } from './networkGuard';
import {
  WINDOW_COLOR_READY,
  parseWorkingWidgetUrl,
  readWindowColorMessage,
  WORKING_WIDGET_BACKGROUND,
  workingWidgetLayout,
  type WorkingWidgetParams,
} from './frameParams';

const WIDGET_ID = 'playground-widget';
// Without window chrome the widget sits square-cornered on the canvas itself.
const BARE_STYLE: GlobalStyle = {
  ...DEFAULT_GLOBAL_STYLE,
  windowBorderRadius: 'none',
};
// Passes the widgets' Drive sign-in check; the network guard keeps every Drive request from going out.
const OFFLINE_DRIVE_TOKEN = 'playground-offline';
const BLOCKED_TOAST_KEY = 'playground-blocked-save';
const PENDING_PROBE_MS = 1000;
// The window stays where the Frame put it; the canvas moves and resizes Frames.
const PINNED_KEYS = new Set<keyof WidgetData>([
  'x',
  'y',
  'w',
  'h',
  'z',
  'maximized',
  'minimized',
]);

const noop = (): void => undefined;

// The Frame's window colour, posted in by the parent Playground page.
let windowColor: string | undefined;
const colorListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('message', (e) => {
    if (e.origin !== window.location.origin || e.source !== window.parent)
      return;
    const msg = readWindowColorMessage(e.data);
    if (!msg || msg.color === windowColor) return;
    windowColor = msg.color;
    colorListeners.forEach((fn) => fn());
  });
  // This chunk can load after the Frame's load event, so ask for the colour.
  if (window.parent !== window)
    window.parent.postMessage(
      { type: WINDOW_COLOR_READY },
      window.location.origin
    );
}
const subscribeColor = (fn: () => void) => {
  colorListeners.add(fn);
  return () => colorListeners.delete(fn);
};
const readColor = () => windowColor;
const resolved = (): Promise<void> => Promise.resolve();
const noSession = (): Promise<LiveSession> =>
  Promise.reject(new Error(BLOCKED_MESSAGE));

// One listener: the mounted board shows the toast.
let showBlockedToast: () => void = noop;
const reportBlocked = (): void => showBlockedToast();

/** Cuts this page off from the backend before any fixture data is written. Runs once. */
let isolation: Promise<void> | null = null;
const isolate = (params: WorkingWidgetParams): Promise<void> => {
  isolation ??= (async () => {
    await disableNetwork(db);
    installNetworkGuard(window, reportBlocked);
    const fixture = WIDGET_FIXTURES[params.widgetType]?.[params.fixture];
    const seeds = fixture?.firestoreDocs;
    seedFirestoreDocs(seeds);
    WIDGET_STUBS[params.widgetType]?.install?.();
    // Offline, a widget's Firestore write never settles. Seeded fixtures already have pending writes, so skip those.
    if (!seeds || Object.keys(seeds).length === 0) watchPendingWrites();
  })();
  return isolation;
};

// A probe still waiting after this long means a write is queued for good; a busy page only delays it.
const PENDING_AFTER_MS = 3000;

const watchPendingWrites = (): void => {
  let probeStarted: number | null = null;
  const timer = window.setInterval(() => {
    if (probeStarted === null) {
      probeStarted = performance.now();
      void waitForPendingWrites(db).then(() => {
        probeStarted = null;
      });
      return;
    }
    if (performance.now() - probeStarted < PENDING_AFTER_MS) return;
    window.clearInterval(timer);
    reportBlocked();
  }, PENDING_PROBE_MS);
};

const buildWidget = (params: WorkingWidgetParams): WidgetData => {
  const fixture = WIDGET_FIXTURES[params.widgetType]?.[params.fixture];
  const base = (WIDGET_DEFAULTS[params.widgetType].config ?? {}) as Record<
    string,
    unknown
  >;
  const layout = workingWidgetLayout(params);
  return {
    id: WIDGET_ID,
    type: params.widgetType,
    x: layout.windowX,
    y: layout.windowY,
    w: params.w,
    h: params.h,
    z: 1,
    flipped: params.showSettings,
    customTitle: fixture?.customTitle ?? null,
    config: structuredClone({ ...base, ...(fixture?.config ?? {}) }),
  };
};

const WorkingBoard: React.FC<{ params: WorkingWidgetParams }> = ({
  params,
}) => {
  const [baseWidget, setWidget] = useState<WidgetData>(() =>
    buildWidget(params)
  );
  const color = useSyncExternalStore(subscribeColor, readColor);
  const widget = useMemo(
    () => (color ? { ...baseWidget, backgroundColor: color } : baseWidget),
    [baseWidget, color]
  );
  const [selectedIdState, setSelectedId] = useState<string | null>(
    params.showSettings ? WIDGET_ID : null
  );
  // Selection shows the toolbar, which is window chrome.
  const selectedId = params.showChrome ? selectedIdState : null;
  const globalStyle = params.showChrome ? DEFAULT_GLOBAL_STYLE : BARE_STYLE;
  const background = params.showChrome
    ? WORKING_WIDGET_BACKGROUND
    : 'bg-transparent';
  useEffect(() => {
    if (params.showChrome) return;
    document.body.style.backgroundColor = 'transparent';
  }, [params.showChrome]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const layout = workingWidgetLayout(params);

  const removeToast = useCallback((id: string) => {
    setToasts((current) =>
      current.filter((t) => t.id !== id && t.replaceKey !== id)
    );
  }, []);
  const addToast = useCallback(
    (
      message: string,
      type: Toast['type'] = 'info',
      action?: Toast['action'],
      options?: { replaceKey?: string; persist?: boolean }
    ) => {
      const id = crypto.randomUUID();
      const replaceKey = options?.replaceKey;
      setToasts((current) => [
        ...current.filter((t) => !replaceKey || t.replaceKey !== replaceKey),
        { id, message, type, action, replaceKey },
      ]);
      if (!options?.persist) window.setTimeout(() => removeToast(id), 4000);
    },
    [removeToast]
  );
  useEffect(() => {
    showBlockedToast = () =>
      addToast(BLOCKED_MESSAGE, 'info', undefined, {
        replaceKey: BLOCKED_TOAST_KEY,
      });
    return () => {
      showBlockedToast = noop;
    };
  }, [addToast]);

  const updateWidget = useCallback(
    (_id: string, updates: Partial<WidgetData>) => {
      const kept = Object.fromEntries(
        Object.entries(updates).filter(
          ([key]) => !PINNED_KEYS.has(key as keyof WidgetData)
        )
      ) as Partial<WidgetData>;
      setWidget((current) => ({
        ...current,
        ...kept,
        config: kept.config
          ? { ...current.config, ...kept.config }
          : current.config,
      }));
    },
    []
  );

  const dashboard = useMemo<Dashboard>(
    () => ({
      id: 'playground-board',
      name: 'Playground',
      background,
      widgets: [widget],
      globalStyle,
      createdAt: 0,
      viewportWidth: layout.pageW,
      viewportHeight: layout.pageH,
    }),
    [widget, background, globalStyle, layout.pageW, layout.pageH]
  );
  const rosters = useMemo(
    () => WIDGET_FIXTURES[params.widgetType]?.[params.fixture].rosters ?? [],
    [params]
  );
  const dashboardValue = useMemo(
    () => ({
      ...buildHarnessDashboard({
        dashboard,
        rosters,
        loading: false,
        selectedWidgetId: selectedId,
        setSelectedWidgetId: setSelectedId,
        updateWidget,
        removeWidget: noop,
        bringToFront: noop,
      }),
      toasts,
      addToast,
      removeToast,
    }),
    [
      dashboard,
      rosters,
      selectedId,
      updateWidget,
      toasts,
      addToast,
      removeToast,
    ]
  );

  return (
    <DashboardContext.Provider value={dashboardValue}>
      <div
        className={`relative overflow-hidden ${background} font-${globalStyle.fontFamily} font-bold`}
        style={{ width: '100vw', height: '100vh' }}
        data-playground-widget-root=""
        data-playground-widget-type={params.widgetType}
        data-playground-fixture={params.fixture}
        data-playground-chrome={params.showChrome ? 'on' : 'off'}
      >
        <WidgetRenderer
          widget={widget}
          isLive={false}
          students={[]}
          updateSessionConfig={resolved}
          updateSessionBackground={resolved}
          startSession={noSession}
          endSession={resolved}
          removeStudent={resolved}
          toggleFreezeStudent={resolved}
          toggleGlobalFreeze={resolved}
          updateWidget={updateWidget}
          removeWidget={noop}
          duplicateWidget={noop}
          bringToFront={noop}
          addToast={addToast}
          globalStyle={globalStyle}
          dashboardBackground={background}
          dashboardSettings={dashboard.settings}
        />
      </div>
      <SettingsDrawerHost />
      <ToastContainer />
    </DashboardContext.Provider>
  );
};

const PageMessage: React.FC<{ text: string }> = ({ text }) => (
  <div
    className="h-screen w-screen flex items-center justify-center bg-white p-6 text-sm text-slate-600"
    data-playground-widget-message=""
  >
    {text}
  </div>
);

const PARSED = parseWorkingWidgetUrl(window.location.search);

type Gate = 'checking' | 'denied' | 'ready';

// One read of the admin doc, then offline for good; no AuthProvider, so nothing here refreshes or signs out the shared session.
const checkAdmin = (): Promise<boolean> => {
  if (isAuthBypass) return Promise.resolve(true);
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop();
      if (!user?.email) {
        resolve(false);
        return;
      }
      getDoc(doc(db, 'admins', user.email.toLowerCase()))
        .then((snap) => resolve(snap.exists()))
        .catch(() => resolve(false));
    });
  });
};

/** The /playground-widget route: admins only, then offline, then the widget. */
export const PlaygroundWidgetPage: React.FC = () => {
  const [gate, setGate] = useState<Gate>('checking');

  useEffect(() => {
    let cancelled = false;
    void checkAdmin().then(async (isAdmin) => {
      if (isAdmin && PARSED.ok) await isolate(PARSED.params);
      if (!cancelled) setGate(isAdmin ? 'ready' : 'denied');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (gate === 'checking') return null;
  if (gate === 'denied')
    return <PageMessage text="Only admins can open the Playground." />;
  if (!PARSED.ok) return <PageMessage text={PARSED.error} />;
  const { params } = PARSED;
  if (
    UNSUPPORTED_FIXTURES[params.widgetType] ||
    !WIDGET_FIXTURES[params.widgetType]
  )
    return <PageMessage text="This widget can't run in the Playground yet." />;

  const fixture = WIDGET_FIXTURES[params.widgetType]?.[params.fixture];
  const Wrapper = WIDGET_STUBS[params.widgetType]?.Wrapper ?? React.Fragment;
  return (
    <AuthContext.Provider
      value={{
        ...buildHarnessAuth(fixture?.auth),
        googleAccessToken: OFFLINE_DRIVE_TOKEN,
      }}
    >
      <DialogProvider>
        <Wrapper>
          <WorkingBoard params={params} />
        </Wrapper>
        <DialogContainer />
      </DialogProvider>
    </AuthContext.Provider>
  );
};
