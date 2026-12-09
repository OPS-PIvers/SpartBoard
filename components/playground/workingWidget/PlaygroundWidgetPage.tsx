// One working widget on grader fixtures, alone in a page a Playground Frame loads in an iframe (UI_PLAYGROUND.md D24 to D26).

import { applyLiveEdits, readLiveEditsMessage } from './liveEditsPage';
import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  collection,
  disableNetwork,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  waitForPendingWrites,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db, isAuthBypass } from '@/config/firebase';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { DashboardContext } from '@/context/DashboardContextValue';
import { DialogProvider } from '@/context/DialogContext';
import { DialogContainer } from '@/components/common/DialogContainer';
import { ToastContainer } from '@/components/common/ToastContainer';
import { WidgetRenderer } from '@/components/widgets/WidgetRenderer';
import { SettingsDrawerHost } from '@/components/settings/SettingsDrawerHost';
import { DraggableWindow } from '@/components/common/DraggableWindow';
import { LazyChunkErrorBoundary } from '@/components/common/LazyChunkErrorBoundary';
import {
  WidgetAccentContext,
  widgetDialogAccent,
} from '@/components/common/widgetAccentContext';
import { WIDGET_SCALING_CONFIG } from '@/components/widgets/WidgetRegistry';
import { UI_CONSTANTS } from '@/config/layout';
import { getTitle } from '@/utils/widgetHelpers';
import { SAMPLE_ROSTERS } from '@/components/common/library/assignStepper/assignStepperTestRosters';

import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import {
  DEFAULT_GLOBAL_STYLE,
  type ClassRoster,
  type GlobalFeature,
  type Dashboard,
  type GlobalStyle,
  type LiveSession,
  type Toast,
  type WidgetData,
  type WidgetType,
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
import { HARNESS_UID } from '@/components/dev/widgetGrader/fixtures/types';
import { WIDGET_STUBS } from '@/components/dev/widgetGrader/stubs';
import { logError } from '@/utils/logError';
import {
  BLOCKED_MESSAGE,
  installNetworkGuard,
  serveDriveFiles,
} from './networkGuard';
import {
  FLAGS_ASKED_MESSAGE,
  WINDOW_COLOR_READY,
  parseWorkingWidgetUrl,
  readWindowColorMessage,
  workingWidgetLayout,
  type WorkingWidgetParams,
} from './frameParams';
import { findWidgetView, type WidgetViewOption } from './widgetViews';
import { listenForTestClicks, replayClicks, unblockAudio } from './pageClicks';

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

// Sample screens load only when a Frame asks for one.
const SceneHost = lazy(() =>
  import('@/components/dev/playgroundScenes').then((m) => ({
    default: ({ params }: { params: WorkingWidgetParams }) => {
      const Scene = params.view
        ? m.sceneFor(params.widgetType, params.view)
        : null;
      // The marker renders only once the scene's Suspense resolves, so Unpack waits for it.
      return Scene ? (
        <>
          <Scene />
          <span hidden data-playground-scene-ready="" />
        </>
      ) : null;
    },
  }))
);

const ALL_ACCESS = (): boolean => true;

// Every feature the widget checks, with its value before the Frame's switches, for the Frame's Previews menu.
const askedFlags = new Map<GlobalFeature, boolean>();
let reportTimer: number | undefined;
const reportAskedFlags = (): void => {
  if (reportTimer !== undefined || window.parent === window) return;
  reportTimer = window.setTimeout(() => {
    reportTimer = undefined;
    window.parent.postMessage(
      {
        type: FLAGS_ASKED_MESSAGE,
        flags: [...askedFlags].map(([id, base]) => ({ id, base })),
      },
      IN_CHAT ? '*' : window.location.origin
    );
  }, 150);
};

/** Applies the Frame's own switches over a feature check and records what was asked. */
const withFrameFlags =
  (check: (id: GlobalFeature) => boolean) =>
  (id: GlobalFeature): boolean => {
    const base = check(id);
    // The first answer stands, so a view's window and its scene never flip one feature back and forth.
    if (!askedFlags.has(id)) {
      askedFlags.set(id, base);
      reportAskedFlags();
    }
    const frameFlags = PARSED.ok ? PARSED.params.flags : undefined;
    return frameFlags?.[id] ?? base;
  };

/** The previews a widget names in the registry show in the menu before the widget checks them. */
const seedWidgetFlags = (
  type: WidgetType,
  check: (id: GlobalFeature) => boolean
): void => {
  for (const [id, def] of Object.entries(FEATURE_DEFAULTS) as [
    GlobalFeature,
    (typeof FEATURE_DEFAULTS)[GlobalFeature],
  ][])
    if (def.widget === type || def.previewWidgets?.includes(type))
      withFrameFlags(check)(id);
};

/** A widget view on sample data, as an admin sees it, with sample classes. */
const SceneContent: React.FC<{ params: WorkingWidgetParams }> = ({
  params,
}) => {
  const auth = React.use(AuthContext);
  const dashboard = React.use(DashboardContext);
  const sceneAuth = useMemo<AuthContextType | undefined>(
    () =>
      auth && {
        ...auth,
        isAdmin: true,
        canAccessFeature: withFrameFlags(ALL_ACCESS),
        canAccessWidget: ALL_ACCESS,
      },
    [auth]
  );
  const sceneDashboard = useMemo(
    () =>
      dashboard && dashboard.rosters.length === 0
        ? { ...dashboard, rosters: SAMPLE_ROSTERS }
        : dashboard,
    [dashboard]
  );
  return (
    <AuthContext.Provider value={sceneAuth}>
      <DashboardContext.Provider value={sceneDashboard}>
        <LazyChunkErrorBoundary>
          <Suspense fallback={null}>
            <SceneHost params={params} />
          </Suspense>
        </LazyChunkErrorBoundary>
      </DashboardContext.Provider>
    </AuthContext.Provider>
  );
};

/** A view that sits inside the widget window keeps the window's real chrome around it. */
const SceneWindow: React.FC<{
  widget: WidgetData;
  globalStyle: GlobalStyle;
  params: WorkingWidgetParams;
}> = ({ widget, globalStyle, params }) => {
  const scaling = WIDGET_SCALING_CONFIG[widget.type];
  return (
    <DraggableWindow
      widget={widget}
      title={getTitle(widget)}
      globalStyle={globalStyle}
    >
      <WidgetAccentContext value={widgetDialogAccent(widget.type)}>
        <div
          className="h-full w-full relative"
          style={{
            padding: scaling?.padding ?? UI_CONSTANTS.WIDGET_PADDING,
            containerType: 'size',
          }}
        >
          <SceneContent params={params} />
        </div>
      </WidgetAccentContext>
    </DraggableWindow>
  );
};

// In a Claude chat the canvas frames this page from Claude's origin; only a window colour crosses.
const IN_CHAT =
  typeof window !== 'undefined' &&
  window.location.pathname.startsWith('/mcp-app/');

// The Frame's window colour, posted in by the parent Playground page.
let windowColor: string | undefined;
const colorListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    if (!IN_CHAT && e.origin !== window.location.origin) return;
    const msg = readWindowColorMessage(e.data);
    if (!msg || msg.color === windowColor) return;
    windowColor = msg.color;
    colorListeners.forEach((fn) => fn());
  });
  // This chunk can load after the Frame's load event, so ask for the colour.
  if (window.parent !== window)
    window.parent.postMessage(
      { type: WINDOW_COLOR_READY },
      IN_CHAT ? '*' : window.location.origin
    );
}
// An edited Frame's changes, kept on the live widget while it runs (Preview).
let stopEdits: () => void = noop;
if (typeof window !== 'undefined') {
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    if (!IN_CHAT && e.origin !== window.location.origin) return;
    const edits = readLiveEditsMessage(e.data);
    if (!edits) return;
    stopEdits();
    stopEdits = applyLiveEdits(document, edits);
  });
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

// Classes the sample data needs on the board, so responses show student names.
let liveRosters: ClassRoster[] = [];
let LiveWrapper: React.FC<{ children: React.ReactNode }> = React.Fragment;
// Each feature as the district's saved access gives it to a teacher; unsaved ones keep their code default.
let savedAccess: ReadonlyMap<GlobalFeature, boolean> = new Map();
const SAVED_ACCESS_MS = 3000;

/** Reads the saved access settings once, while the page is still online. */
const loadSavedAccess = async (): Promise<void> => {
  if (isAuthBypass) return;
  try {
    const snap = await Promise.race([
      getDocs(collection(db, 'global_permissions_public')),
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error('timeout')), SAVED_ACCESS_MS)
      ),
    ]);
    savedAccess = new Map(
      snap.docs.map((d) => {
        const rollout = d.get('rolloutPercent') as unknown;
        const on =
          d.get('enabled') === true &&
          d.get('accessLevel') === 'public' &&
          (typeof rollout !== 'number' || rollout >= 100);
        return [d.id as GlobalFeature, on];
      })
    );
  } catch {
    savedAccess = new Map();
  }
};

// Preview features the sample data turns on, so the widget shows the views an admin sees.
let liveFeatures: ReadonlySet<GlobalFeature> = new Set();
// Where the widget starts on sample data, so its own buttons are in view.
let liveConfig: Record<string, unknown> = {};

/** Cuts this page off from the backend before any fixture data is written. Runs once. */
let isolation: Promise<void> | null = null;
const isolate = (params: WorkingWidgetParams): Promise<void> => {
  isolation ??= (async () => {
    await disableNetwork(db);
    installNetworkGuard(window, reportBlocked);
    // A view is a sample screen, so it never opens on the empty library.
    const data =
      params.view && params.fixture === 'empty' ? 'typical' : params.fixture;
    const fixture = WIDGET_FIXTURES[params.widgetType]?.[data];
    const live =
      data === 'typical'
        ? (await import('@/components/dev/playgroundLiveData')).liveDataFor(
            params.widgetType
          )
        : null;
    const seeds = { ...fixture?.firestoreDocs, ...live?.firestoreDocs };
    seedFirestoreDocs(seeds);
    if (live) {
      serveDriveFiles(live.driveFiles);
      liveRosters = live.rosters;
      liveFeatures = new Set(live.features ?? []);
      liveConfig = live.config ?? {};
      if (live.Wrapper) LiveWrapper = live.Wrapper;
      // The bypass harness has no signed-in user; student-name lookups need the teacher's uid.
      if (isAuthBypass && !auth.currentUser)
        Object.defineProperty(auth, 'currentUser', {
          configurable: true,
          get: () => ({
            uid: HARNESS_UID,
            getIdToken: () => Promise.resolve('playground'),
          }),
          set: noop,
        });
      // The auth-bypass harness reads Drive files from its local mock Drive instead.
      if (isAuthBypass && live.bypassDrivePrefix)
        for (const [id, body] of Object.entries(live.driveFiles))
          localStorage.setItem(
            `${live.bypassDrivePrefix}:${HARNESS_UID}:${id}`,
            JSON.stringify(body)
          );
    }
    WIDGET_STUBS[params.widgetType]?.install?.();
    const pageAuth = buildHarnessAuth(
      WIDGET_FIXTURES[params.widgetType]?.[params.fixture]?.auth
    );
    seedWidgetFlags(
      params.widgetType,
      params.view
        ? ALL_ACCESS
        : (id) =>
            liveFeatures.has(id) ||
            (savedAccess.get(id) ?? pageAuth.canAccessFeature(id))
    );
    // Offline, a widget's Firestore write never settles. Seeds stay pending, so a seeded page watches its collections instead.
    if (Object.keys(seeds).length === 0) watchPendingWrites();
    else watchSeededCollections(Object.keys(seeds));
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

/** Reports a write to any collection the fixture seeded: any change after the first snapshot. */
const watchSeededCollections = (paths: string[]): void => {
  const parents = new Set(
    paths.map((path) => path.split('/').slice(0, -1).join('/'))
  );
  const stops: (() => void)[] = [];
  const report = (): void => {
    stops.forEach((stop) => stop());
    reportBlocked();
  };
  for (const parent of parents) {
    let first = true;
    stops.push(
      onSnapshot(collection(db, parent), (snap) => {
        if (!first && snap.docChanges().length > 0) report();
        first = false;
      })
    );
  }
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
    config: structuredClone({
      ...base,
      ...(fixture?.config ?? {}),
      ...liveConfig,
    }),
  };
};

const WorkingBoard: React.FC<{ params: WorkingWidgetParams }> = ({
  params,
}) => {
  const [baseWidget, setWidget] = useState<WidgetData>(() =>
    buildWidget(params)
  );
  const color = useSyncExternalStore(subscribeColor, readColor);
  // The Frame's saved clicks run once the widget has drawn.
  useEffect(() => {
    void replayClicks(params);
  }, [params]);
  const widget = useMemo(
    () => (color ? { ...baseWidget, backgroundColor: color } : baseWidget),
    [baseWidget, color]
  );
  const [selectedIdState, setSelectedId] = useState<string | null>(
    params.showSettings || params.showToolbar ? WIDGET_ID : null
  );
  // Selection shows the tool menu, which only has room when the toolbar is on.
  const selectedId =
    params.showToolbar || params.showSettings ? selectedIdState : null;
  const sceneView: WidgetViewOption | null = findWidgetView(
    params.widgetType,
    params.view
  );
  const globalStyle = params.showChrome ? DEFAULT_GLOBAL_STYLE : BARE_STYLE;
  // No page around the window: the Frame on the canvas is the window's edge.
  const background = 'bg-transparent';
  useEffect(() => {
    document.body.style.backgroundColor = 'transparent';
  }, []);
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
    () => [
      ...(WIDGET_FIXTURES[params.widgetType]?.[params.fixture].rosters ?? []),
      ...liveRosters,
    ],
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
        data-playground-view={sceneView?.id ?? 'widget'}
        data-playground-clicks={params.clicks?.length}
      >
        {sceneView?.surface === 'page' ? (
          <div
            className="absolute inset-0 overflow-hidden bg-white"
            style={{ containerType: 'size' }}
            data-playground-page=""
          >
            <SceneContent params={params} />
          </div>
        ) : sceneView ? (
          <SceneWindow
            widget={widget}
            globalStyle={globalStyle}
            params={params}
          />
        ) : (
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
        )}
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
if (PARSED.ok && window.parent !== window) {
  unblockAudio();
  listenForTestClicks(PARSED.params, IN_CHAT);
}

type Gate = 'checking' | 'denied' | 'ready' | 'failed';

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

/** The /playground-widget route: admins only, then offline, then the widget; in a Claude chat the connector checked the admin. */
export const PlaygroundWidgetPage: React.FC<{ adminCheck?: boolean }> = ({
  adminCheck = true,
}) => {
  const [gate, setGate] = useState<Gate>('checking');

  useEffect(() => {
    let cancelled = false;
    const allowed = adminCheck ? checkAdmin() : Promise.resolve(true);
    void allowed
      .then(async (isAdmin) => {
        if (isAdmin && PARSED.ok) {
          await loadSavedAccess();
          await isolate(PARSED.params);
        }
        return isAdmin;
      })
      .then((isAdmin) => {
        if (!cancelled) setGate(isAdmin ? 'ready' : 'denied');
      })
      .catch((err: unknown) => {
        logError('playground.widgetGate', err);
        if (!cancelled) setGate('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [adminCheck]);

  if (gate === 'checking') return null;
  if (gate === 'denied')
    return <PageMessage text="Only admins can open the Playground." />;
  if (gate === 'failed')
    return <PageMessage text="This widget couldn't open. Reload the page." />;
  if (!PARSED.ok) return <PageMessage text={PARSED.error} />;
  const { params } = PARSED;
  if (
    UNSUPPORTED_FIXTURES[params.widgetType] ||
    !WIDGET_FIXTURES[params.widgetType]
  )
    return <PageMessage text="This widget can't run in the Playground yet." />;

  const fixture = WIDGET_FIXTURES[params.widgetType]?.[params.fixture];
  const Wrapper = WIDGET_STUBS[params.widgetType]?.Wrapper ?? React.Fragment;
  const harnessAuth = buildHarnessAuth(fixture?.auth);
  const baseAccess = (id: GlobalFeature): boolean =>
    liveFeatures.has(id) ||
    (savedAccess.get(id) ?? harnessAuth.canAccessFeature(id));
  return (
    <AuthContext.Provider
      value={{
        ...harnessAuth,
        canAccessFeature: withFrameFlags(baseAccess),
        googleAccessToken: OFFLINE_DRIVE_TOKEN,
      }}
    >
      <DialogProvider>
        <Wrapper>
          <LiveWrapper>
            <WorkingBoard params={params} />
          </LiveWrapper>
        </Wrapper>
        <DialogContainer />
      </DialogProvider>
    </AuthContext.Provider>
  );
};
