// One real widget in DraggableWindow on fixtures at /widget-grader-dev (auth-bypass builds only), for the widget grader.

import React, {
  Profiler,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { disableNetwork } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import { DashboardContext } from '@/context/DashboardContextValue';
import { DialogProvider } from '@/context/DialogContext';
import { DialogContainer } from '@/components/common/DialogContainer';
import { WidgetRenderer } from '@/components/widgets/WidgetRenderer';
import { SettingsDrawerHost } from '@/components/settings/SettingsDrawerHost';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import {
  DEFAULT_GLOBAL_STYLE,
  type ClassRoster,
  type Dashboard,
  type GlobalStyle,
  type LiveSession,
  type WidgetData,
} from '@/types';
import { WIDGET_FIXTURES, UNSUPPORTED_FIXTURES } from './fixtures';
import { parseHarnessParams, type HarnessParams } from './harnessParams';
import { buildHarnessAuth, buildHarnessDashboard } from './harnessContexts';
import { seedFirestoreDocs } from './harnessSeed';
import { installGraderStatus, recordCommit } from './graderStatus';
import { WIDGET_STUBS } from './stubs';

export const BOARD_WIDTH = 1920;
export const BOARD_HEIGHT = 1080;
const BOARD_BACKGROUND = 'bg-linear-to-br from-slate-900 to-slate-700';
const ORIGIN = 120;
const GAP = 40;
const QUIET_MS = 250;
const SETTLE_TIMEOUT_MS = 4000;
// Any spinner (a lazy chunk's Suspense fallback included) delays ready; only the classic one counts as stalled.
const STALLED_SELECTOR =
  ':is([data-draggable-window], [data-widget-portal]) .animate-spin.border-b-2.border-blue-600, [data-testid="settings-drawer-skeleton"]';
const PENDING_SELECTOR = `${STALLED_SELECTOR}, :is([data-draggable-window], [data-widget-portal]) .animate-spin`;

// A non-default global style for the V5 theming check.
const ALT_GLOBAL_STYLE: GlobalStyle = {
  ...DEFAULT_GLOBAL_STYLE,
  fontFamily: 'mono',
  windowTransparency: 0.2,
  windowBorderRadius: 'none',
};

const noop = (): void => undefined;
const resolved = (): Promise<void> => Promise.resolve();
const noSession = (): Promise<LiveSession> =>
  Promise.reject(new Error('Live sessions are off in the grader harness'));

const status = installGraderStatus();
// Fixtures stand in for Firestore; any listener a widget opens reads the empty local cache.
void disableNetwork(db);
const PARSED = parseHarnessParams(window.location.search);
if (PARSED.ok && PARSED.params.state === 'offline') {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => false,
  });
}
if (PARSED.ok) WIDGET_STUBS[PARSED.params.type]?.install?.();

if (PARSED.ok) {
  seedFirestoreDocs(
    WIDGET_FIXTURES[PARSED.params.type]?.[PARSED.params.fixture].firestoreDocs
  );
}

const rostersFor = (
  params: HarnessParams,
  fixtureRosters: ClassRoster[]
): ClassRoster[] => {
  if (params.state === 'noRoster' || params.state === 'loading') return [];
  if (params.state === 'error') {
    return fixtureRosters.map((r) => ({
      ...r,
      students: [],
      loadError: 'Could not load the student list.',
    }));
  }
  return fixtureRosters;
};

const buildWidgets = (params: HarnessParams): WidgetData[] => {
  const fixture = WIDGET_FIXTURES[params.type]?.[params.fixture];
  const base = (WIDGET_DEFAULTS[params.type].config ?? {}) as Record<
    string,
    unknown
  >;
  const own = (fixture?.config ?? {}) as Record<string, unknown>;
  return Array.from({ length: params.count }, (_, i) => ({
    id: `grader-${params.type}-${i + 1}`,
    type: params.type,
    x: ORIGIN + i * (params.w + GAP),
    y: ORIGIN,
    w: params.w,
    h: params.h,
    z: i + 1,
    flipped: i === 0 && params.settingsOpen,
    maximized: i === 0 && params.maximized,
    // Only the first instance gets the fixture so R5 can check the second doesn't inherit it.
    customTitle: i === 0 ? (fixture?.customTitle ?? null) : null,
    config: structuredClone({
      ...base,
      ...(i === 0 ? own : {}),
    }),
  }));
};

const useSettledSignal = (expected: number): boolean => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let quietTimer: number | undefined;
    let cancelled = false;
    let mutations = 0;
    const started = performance.now();
    const settled = (selector = PENDING_SELECTOR): boolean =>
      // Maximized and spotlighted windows portal to body, so look document-wide.
      document.querySelectorAll('[data-draggable-window]').length >= expected &&
      !document.querySelector(selector);
    const finish = () => {
      if (cancelled) return;
      cancelled = true;
      observer.disconnect();
      status.ready = true;
      setReady(true);
    };
    const nextFrame = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    // Finish only after a rendered frame with no new mutations, so ResizeObserver state has landed.
    const confirm = async () => {
      const seen = mutations;
      await document.fonts.ready;
      await nextFrame();
      await nextFrame();
      if (cancelled || mutations !== seen) return;
      finish();
    };
    const check = () => {
      mutations++;
      window.clearTimeout(quietTimer);
      if (performance.now() - started > SETTLE_TIMEOUT_MS) {
        if (!settled(STALLED_SELECTOR))
          status.errors.push('Grader harness: widget never settled');
        finish();
        return;
      }
      quietTimer = window.setTimeout(() => {
        if (settled()) void confirm();
        else check();
      }, QUIET_MS);
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    check();
    return () => {
      cancelled = true;
      observer.disconnect();
      window.clearTimeout(quietTimer);
    };
  }, [expected]);
  return ready;
};

const HarnessBoard: React.FC<{ params: HarnessParams }> = ({ params }) => {
  const [widgets, setWidgets] = useState<WidgetData[]>(() =>
    buildWidgets(params)
  );
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(
    params.selected ? `grader-${params.type}-1` : null
  );
  const ready = useSettledSignal(params.count);
  const globalStyle =
    params.style === 'alt' ? ALT_GLOBAL_STYLE : DEFAULT_GLOBAL_STYLE;

  const updateWidget = useCallback(
    (id: string, updates: Partial<WidgetData>) => {
      setWidgets((current) =>
        current.map((w) =>
          w.id === id
            ? {
                ...w,
                ...updates,
                config: updates.config
                  ? { ...w.config, ...updates.config }
                  : w.config,
              }
            : w
        )
      );
    },
    []
  );
  const removeWidget = useCallback((id: string) => {
    setWidgets((current) => current.filter((w) => w.id !== id));
  }, []);
  const bringToFront = useCallback((id: string) => {
    setWidgets((current) => {
      const top = Math.max(...current.map((w) => w.z));
      return current.map((w) =>
        w.id === id && w.z < top ? { ...w, z: top + 1 } : w
      );
    });
  }, []);

  const rosters = useMemo(
    () =>
      rostersFor(
        params,
        WIDGET_FIXTURES[params.type]?.[params.fixture].rosters ?? []
      ),
    [params]
  );
  const dashboard = useMemo<Dashboard>(
    () => ({
      id: 'grader-board',
      name: 'Grader board',
      background: BOARD_BACKGROUND,
      widgets,
      globalStyle,
      createdAt: 0,
      viewportWidth: BOARD_WIDTH,
      viewportHeight: BOARD_HEIGHT,
    }),
    [widgets, globalStyle]
  );
  const dashboardValue = useMemo(
    () =>
      buildHarnessDashboard({
        dashboard,
        rosters,
        loading: params.state === 'loading',
        selectedWidgetId,
        setSelectedWidgetId,
        updateWidget,
        removeWidget,
        bringToFront,
      }),
    [
      dashboard,
      rosters,
      params.state,
      selectedWidgetId,
      updateWidget,
      removeWidget,
      bringToFront,
    ]
  );

  return (
    <DashboardContext.Provider value={dashboardValue}>
      <div
        // Same font classes DashboardView puts on the board root.
        className={`relative overflow-hidden ${BOARD_BACKGROUND} font-${globalStyle.fontFamily} font-bold`}
        style={{ width: BOARD_WIDTH, height: BOARD_HEIGHT }}
        data-grader-board=""
        data-grader-ready={ready ? 'true' : 'false'}
        data-grader-type={params.type}
        data-grader-fixture={params.fixture}
      >
        {widgets.map((widget) => (
          <Profiler key={widget.id} id={widget.id} onRender={recordCommit}>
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
              removeWidget={removeWidget}
              duplicateWidget={noop}
              bringToFront={bringToFront}
              addToast={noop}
              globalStyle={globalStyle}
              dashboardBackground={BOARD_BACKGROUND}
              dashboardSettings={dashboard.settings}
            />
          </Profiler>
        ))}
      </div>
      <SettingsDrawerHost />
    </DashboardContext.Provider>
  );
};

const HarnessMessage: React.FC<{ text: string }> = ({ text }) => {
  useEffect(() => {
    status.errors.push(`Grader harness: ${text}`);
    status.ready = true;
  }, [text]);
  return (
    <div
      className="p-6 text-sm text-slate-700"
      data-grader-ready="true"
      data-grader-error=""
    >
      {text}
    </div>
  );
};

export const WidgetGraderHarness: React.FC = () => {
  if (!PARSED.ok) return <HarnessMessage text={PARSED.error} />;
  const { params } = PARSED;
  const authValue = buildHarnessAuth(
    WIDGET_FIXTURES[params.type]?.[params.fixture].auth
  );
  const unsupported = UNSUPPORTED_FIXTURES[params.type];
  if (unsupported)
    return (
      <HarnessMessage
        text={`${params.type} is not supported: ${unsupported}`}
      />
    );
  if (!WIDGET_FIXTURES[params.type])
    return <HarnessMessage text={`${params.type} has no fixtures yet`} />;
  const Wrapper = WIDGET_STUBS[params.type]?.Wrapper ?? React.Fragment;
  return (
    <AuthContext.Provider value={authValue}>
      <DialogProvider>
        <Wrapper>
          <HarnessBoard params={params} />
        </Wrapper>
        <DialogContainer />
      </DialogProvider>
    </AuthContext.Provider>
  );
};
