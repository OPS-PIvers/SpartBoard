import { Button } from '@/components/common/Button';
import React, {
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ExternalLink, Play, RotateCcw } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { loadPublishedTour } from '@/components/tours/publishedTours';
import {
  parseTourRun,
  startTourRunLog,
  writeTourRun,
  type TourRun,
  type TourRunLog,
} from '@/components/tours/tourRuns';
import { logError } from '@/utils/logError';
import {
  canOpenWebTours,
  canPlayWebTours,
  extensionId,
  openWebTour,
  pingExtension,
  savedWebTourStep,
  startWebTour,
  updateExtension,
  WEB_TOUR_PROTOCOL,
  type ExtensionStatus,
  type OpenedWebTour,
  type OpenResult,
  type WebTourPortEvent,
} from './extensionClient';
import {
  ADMIN_RUN_PICTURE_PROTOCOL,
  CONDITIONS_PROTOCOL,
  OPEN_URL_PROTOCOL,
  PICK_ANY_PROTOCOL,
  SCORED_MATCH_PROTOCOL,
} from './extensionProtocol';
import {
  buildHandoff,
  hubGateOf,
  loadPictures,
  eventFitsTour,
  reducePlay,
  startUrlAt,
  startUrlOf,
  type HubPlay,
  type LoadedPicture,
} from './webTourHub';
import { useWebTourWatch } from './useWebTourWatch';
import { webTourSequenceOf, type WebTourSequenceStep } from './tourSequence';
import type {
  ExtensionUpdateStatus,
  WebTourOpenFailure,
  WebTourSavedStep,
} from './extensionProtocol';
import { FROM_PUBLIC_LINK_PATH, parseTourPath, START_PARAM } from './tourLinks';
import { setIdForPublicLink } from './publicLinkStart';
import { scrubLocator } from './recordedSteps';
import { fixKey, runFixClues } from './fixClues';
import { uploadCapturedPicture } from './intakeSave';
import { StepsView } from '@/components/tours/steps/StepsView';
import { StepsWalkthrough } from '@/components/tours/steps/StepsWalkthrough';
import {
  stepsFromWebTour,
  type StepPictures,
} from '@/components/tours/steps/stepsModel';
import { useStepsLabels } from '@/components/tours/steps/useStepsLabels';
import { isWebTourSet } from '@/components/widgets/GuidedLearning/utils/liveTour';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';
import { PageLoader } from '@/components/common/PageLoader';
import { lazyNamed } from '@/utils/lazyNamed';

const SignInPage = lazyNamed(
  () => import('@/components/auth/SignInPage'),
  'SignInPage'
);

interface HubTour {
  title: string;
  version: number;
  steps: WebTourSequenceStep[];
  startUrl: string;
  startPage?: string;
}

type TourLoad =
  { kind: 'loading' } | { kind: 'missing' } | { kind: 'ready'; tour: HubTour };

const savedRunKey = (setId: string, uid: string) =>
  `spart:web-tour-run:${setId}:${uid}`;

function readSavedRun(setId: string, uid: string, v: number): TourRun | null {
  try {
    const raw = window.sessionStorage.getItem(savedRunKey(setId, uid));
    const run = raw ? parseTourRun(JSON.parse(raw), setId) : null;
    return run && run.v === v && !run.done && run.exit === undefined
      ? run
      : null;
  } catch {
    return null;
  }
}

function saveRun(setId: string, uid: string, run: TourRun) {
  try {
    const key = savedRunKey(setId, uid);
    if (run.done || run.exit !== undefined) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(run));
    }
  } catch {
    // Without session storage a reload starts a new run.
  }
}

const openRunLog = (
  setId: string,
  uid: string,
  v: number,
  furthest: number,
  admin: boolean
): TourRunLog =>
  startTourRunLog(
    setId,
    uid,
    {
      v,
      furthest,
      surface: 'web',
      from: readSavedRun(setId, uid, v) ?? undefined,
      admin,
    },
    (run) => {
      saveRun(setId, uid, run);
      return writeTourRun(setId, uid, run);
    }
  );

async function loadHubTour(setId: string): Promise<HubTour | null> {
  const published = await loadPublishedTour(setId);
  const set = published?.set;
  if (!published || !set || !isWebTourSet(set)) return null;
  const steps = webTourSequenceOf(set);
  const startUrl = startUrlOf(steps, set.webStartUrl);
  if (steps.length === 0 || !startUrl) return null;
  return {
    title: set.title,
    version: published.publishedAt,
    steps,
    startUrl,
    ...(set.webStartUrl ? { startPage: set.webStartUrl } : {}),
  };
}

const Loader: React.FC = () => <PageLoader className="bg-white" />;

const Unavailable: React.FC = () => {
  const { t } = useTranslation();
  return (
    <main className="h-screen h-dvh overflow-y-auto bg-white px-4 py-12 pb-16">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-xl font-semibold text-slate-900">
          {t('webTourHub.unavailableTitle')}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {t('webTourHub.unavailableBody')}
        </p>
      </div>
    </main>
  );
};

type OpenState =
  'checking' | 'saved' | 'opening' | 'open' | 'failed' | 'fallback';

interface Refusal {
  why: WebTourOpenFailure;
  stepIndex?: number;
}

export const WebTourHubPage: React.FC = () => {
  const setId = parseTourPath(window.location.pathname);
  const [open, setOpen] = useState<OpenState>(setId ? 'checking' : 'fallback');
  const [protocol, setProtocol] = useState(0);
  const [tour, setTour] = useState<OpenedWebTour>({});
  const [saved, setSaved] = useState<WebTourSavedStep | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [checks, setChecks] = useState(0);
  const savedAsk = useRef(0);

  const settle = (
    result: OpenResult,
    stepIndex: number | undefined,
    otherwise: 'failed' | 'fallback'
  ) => {
    if (result.ok) {
      savedAsk.current++;
      setSaved(null);
      setTour({ title: result.title, steps: result.steps });
      setRefusal(null);
      setOpen('open');
    } else if (result.why) {
      setRefusal({ why: result.why, stepIndex });
      setOpen('failed');
    } else {
      setRefusal(null);
      setOpen(otherwise);
    }
  };
  const settleFirst = useEffectEvent((result: OpenResult) =>
    settle(result, undefined, 'fallback')
  );

  useEffect(() => {
    if (!setId) return;
    let cancelled = false;
    void pingExtension().then(async (status) => {
      if (cancelled) return;
      if (status.kind !== 'ready' || !canOpenWebTours(status)) {
        setOpen('fallback');
        return;
      }
      setProtocol(status.protocol);
      const kept = await savedWebTourStep(setId, status.protocol);
      if (cancelled) return;
      if (kept) {
        setSaved(kept);
        setOpen('saved');
        return;
      }
      const result = await openWebTour(setId);
      if (!cancelled) settleFirst(result);
    });
    return () => {
      cancelled = true;
    };
  }, [setId, checks]);

  if (open === 'checking') return <Loader />;
  if (!setId || open === 'fallback') return <SignedInHub />;

  const openAt = async (stepIndex?: number) => {
    setOpen('opening');
    const result = await openWebTour(setId, stepIndex);
    settle(result, stepIndex, refusal ? 'fallback' : 'failed');
    return result.ok;
  };
  if (refusal) {
    return (
      <Refused
        why={refusal.why}
        busy={open === 'opening'}
        onRetry={() => void openAt(refusal.stepIndex)}
        onUpdated={() => {
          setRefusal(null);
          setOpen('checking');
          setChecks((n) => n + 1);
        }}
      />
    );
  }
  return (
    <OpenedTour
      setId={setId}
      protocol={protocol}
      state={open}
      tour={tour}
      saved={saved}
      onOpen={openAt}
      onStopped={() => {
        const ask = ++savedAsk.current;
        void savedWebTourStep(setId, protocol).then((kept) => {
          if (ask === savedAsk.current) setSaved(kept);
        });
      }}
    />
  );
};

const TourNotice: React.FC<{
  eyebrowAs?: 'p' | 'h1';
  children: React.ReactNode;
}> = ({ eyebrowAs = 'p', children }) => {
  const { t } = useTranslation();
  return (
    <main className="h-screen h-dvh overflow-y-auto bg-white px-4 py-12 pb-16">
      <div className="mx-auto max-w-2xl" aria-live="polite">
        <SectionLabel
          as={eyebrowAs}
          size="xs"
          weight="semibold"
          tracking="wide"
          space="none"
        >
          {t('webTourHub.eyebrow')}
        </SectionLabel>
        {children}
      </div>
    </main>
  );
};

const REFUSAL_TEXT = {
  'no-access': 'webTourHub.noAccess',
  'signed-out': 'webTourHub.signedOut',
  'not-set-up': 'webTourHub.notSetUp',
  offline: 'webTourHub.offline',
} as const;

const Refused: React.FC<{
  why: WebTourOpenFailure;
  busy: boolean;
  onRetry: () => void;
  onUpdated: () => void;
}> = ({ why, busy, onRetry, onUpdated }) => {
  const { t } = useTranslation();
  if (why === 'not-found') return <Unavailable />;
  if (why === 'needs-update') {
    return (
      <TourNotice eyebrowAs="h1">
        <div className="mt-4">
          <NeedsUpdate canUpdate onUpdated={onUpdated} />
        </div>
      </TourNotice>
    );
  }
  return (
    <TourNotice>
      <h1 className="mt-1 text-xl font-semibold text-slate-900">
        {t(REFUSAL_TEXT[why])}
      </h1>
      {why === 'offline' && (
        // no-tour-anchor: the /tour page is outside the board, where live tours never run
        <Button
          type="button"
          onClick={onRetry}
          disabled={busy}
          textCase="sentence"
          className="mt-4"
        >
          {busy ? (
            <Spinner size="sm" />
          ) : (
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
          )}
          {t('webTourHub.tryAgain')}
        </Button>
      )}
    </TourNotice>
  );
};

const OpenedTour: React.FC<{
  setId: string;
  protocol: number;
  state: Exclude<OpenState, 'checking' | 'fallback'>;
  tour: OpenedWebTour;
  saved: WebTourSavedStep | null;
  onOpen: (stepIndex?: number) => Promise<boolean>;
  onStopped: () => void;
}> = ({ setId, protocol, state, tour, saved, onOpen, onStopped }) => {
  const { t } = useTranslation();
  const [play, setPlay] = useState<HubPlay>({ kind: 'idle' });
  const [epoch, setEpoch] = useState(0);
  const [pressed, setPressed] = useState<'resume' | 'startOver'>('startOver');
  useWebTourWatch({
    setId,
    enabled: true,
    protocol,
    live: play.kind === 'playing',
    waiting: play.kind === 'idle',
    epoch,
    onEvent: (event) => {
      setPlay((prev) => reducePlay(prev, event));
      if (event.type === 'web-tour/closed' || event.type === 'web-tour/exit')
        onStopped();
      return true;
    },
  });
  const { title } = tour;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  const notStarted = play.kind === 'idle' && state !== 'open';
  const stopped =
    notStarted || play.kind === 'closed' || play.kind === 'exited'
      ? saved
      : null;
  const status =
    play.kind === 'closed'
      ? t('webTourHub.closed')
      : play.kind === 'exited'
        ? t('webTourHub.exited')
        : play.kind === 'done'
          ? t('webTourHub.done')
          : notStarted && saved
            ? null
            : t('webTourHub.openedTitle');
  const stepIndex =
    'index' in play ? play.index : notStarted ? saved?.stepIndex : undefined;
  const total = tour.steps ?? saved?.steps;
  const stepLine =
    stepIndex === undefined
      ? null
      : total === undefined
        ? t('webTourHub.stepNumber', { number: stepIndex + 1 })
        : t('webTourHub.stepOf', { number: stepIndex + 1, total });
  const [heading, ...lines] = [title, status, stepLine].filter(
    (line): line is string => !!line
  );
  const press = async (button: 'resume' | 'startOver', from?: number) => {
    const previous = play;
    setPressed(button);
    setPlay({ kind: 'idle' });
    const started = await onOpen(from);
    setEpoch((n) => n + 1);
    setPlay((now) =>
      started ? { kind: 'idle' } : now.kind === 'idle' ? previous : now
    );
  };
  const iconFor = (button: 'resume' | 'startOver') =>
    state === 'opening' && pressed === button ? (
      <Spinner size="sm" />
    ) : (
      <RotateCcw className="w-4 h-4" aria-hidden="true" />
    );
  return (
    <TourNotice>
      <h1 className="mt-1 text-xl font-semibold text-slate-900 wrap-break-word">
        {heading}
      </h1>
      {lines.map((line) => (
        <p key={line} className="mt-2 text-sm text-slate-600">
          {line}
        </p>
      ))}
      {state === 'failed' && (
        <p className="mt-2 text-sm text-red-700">
          {t('webTourHub.startFailed')}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {stopped && (
          // no-tour-anchor: the /tour page is outside the board, where live tours never run
          <Button
            type="button"
            onClick={() => void press('resume', stopped.stepIndex)}
            disabled={state === 'opening'}
            textCase="sentence"
          >
            {iconFor('resume')}
            {t('webTourHub.resume', { number: stopped.resumeAt + 1 })}
          </Button>
        )}
        {/* no-tour-anchor: the /tour page is outside the board, where live tours never run */}
        <Button
          type="button"
          variant={stopped ? 'outline' : 'primary'}
          onClick={() => void press('startOver')}
          disabled={state === 'opening'}
          textCase="sentence"
        >
          {iconFor('startOver')}
          {t('webTourHub.startOver')}
        </Button>
      </div>
    </TourNotice>
  );
};

const FromPublicLink: React.FC = () => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('t') ?? '';
    let cancelled = false;
    void setIdForPublicLink(token).then((setId) => {
      if (cancelled) return;
      if (!setId) setFailed(true);
      else
        window.location.replace(
          `/tour/${encodeURIComponent(setId)}?${START_PARAM}=1`
        );
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return failed ? <Unavailable /> : <Loader />;
};

const SignedInHub: React.FC = () => {
  const { user, loading, globalPermissionsLoaded, isAdmin, canAccessFeature } =
    useAuth();
  if (loading) return <Loader />;
  if (!user) {
    return (
      <Suspense fallback={<Loader />}>
        <SignInPage />
      </Suspense>
    );
  }
  if (!globalPermissionsLoaded || isAdmin === null) return <Loader />;
  if (window.location.pathname === FROM_PUBLIC_LINK_PATH) {
    return canAccessFeature('web-tours') ? <FromPublicLink /> : <Unavailable />;
  }
  const setId = parseTourPath(window.location.pathname);
  if (!setId || !canAccessFeature('web-tours')) return <Unavailable />;
  return (
    <Hub
      key={`${setId}:${user.uid}`}
      setId={setId}
      uid={user.uid}
      admin={isAdmin}
    />
  );
};

const AutoStart: React.FC<{ onStart: () => void }> = ({ onStart }) => {
  const fire = useEffectEvent(onStart);
  useEffect(() => fire(), []);
  return null;
};

const Hub: React.FC<{ setId: string; uid: string; admin: boolean }> = ({
  setId,
  uid,
  admin,
}) => {
  const { t } = useTranslation();
  const stepsLabels = useStepsLabels();
  const [load, setLoad] = useState<TourLoad>({ kind: 'loading' });
  const [extension, setExtension] = useState<ExtensionStatus | null>(null);
  const [pictures, setPictures] = useState<Map<string, LoadedPicture> | null>(
    null
  );
  const [pictureUrls, setPictureUrls] = useState<Map<string, string>>(
    new Map()
  );
  const [play, setPlay] = useState<HubPlay>({ kind: 'idle' });
  const [wantsStart, setWantsStart] = useState(
    () => new URLSearchParams(window.location.search).get(START_PARAM) === '1'
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(START_PARAM)) return;
    url.searchParams.delete(START_PARAM);
    window.history.replaceState(window.history.state, '', url);
  }, []);
  const [watchEpoch, setWatchEpoch] = useState(0);
  const [startFailed, setStartFailed] = useState(false);
  const exitAt = useRef<number | null>(null);
  const log = useRef<TourRunLog | null>(null);
  const finishedLog = useRef<TourRunLog | null>(null);
  const startedHere = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const urls = new Map<string, string>();
    void loadHubTour(setId)
      .catch((err: unknown) => {
        logError('WebTourHubPage.load', err, { setId });
        return null;
      })
      .then((tour) => {
        if (cancelled) return;
        setLoad(tour ? { kind: 'ready', tour } : { kind: 'missing' });
        if (!tour) return;
        const onPicture = (id: string, pic: LoadedPicture) => {
          if (cancelled) return;
          const blob = new Blob([pic.bytes as BlobPart], { type: pic.mime });
          urls.set(id, URL.createObjectURL(blob));
          setPictureUrls(new Map(urls));
        };
        void loadPictures(setId, tour.steps, undefined, onPicture).then(
          (map) => {
            if (!cancelled) setPictures(map);
          }
        );
      });
    void pingExtension().then((status) => {
      if (!cancelled) setExtension(status);
    });
    return () => {
      cancelled = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [setId]);

  const playable = extension !== null && canPlayWebTours(extension);
  const extensionProtocol =
    extension?.kind === 'ready' ? extension.protocol : 0;
  const storeId = extensionId();
  const tour = load.kind === 'ready' ? load.tour : null;
  const viewSteps = useMemo(
    () => (tour ? stepsFromWebTour(tour.steps) : []),
    [tour]
  );
  const viewPictures = useMemo<StepPictures>(
    () =>
      Object.fromEntries(
        (tour?.steps ?? []).flatMap<[string, StepPictures[string]]>((step) => {
          if (!step.web?.picture) return [];
          const src = pictureUrls.get(step.id);
          return [
            [
              step.id,
              src
                ? { status: 'ready' as const, src }
                : pictures === null
                  ? { status: 'loading' as const }
                  : { status: 'failed' as const },
            ],
          ];
        })
      ),
    [tour, pictureUrls, pictures]
  );

  const onSuggest = async (
    event: Extract<WebTourPortEvent, { type: 'web-tour/suggest' }>
  ) => {
    const own = tour?.steps[event.stepIndex]?.web?.locator;
    const run = log.current ?? finishedLog.current;
    if (!own || !run) return;
    const fix = runFixClues(scrubLocator(event.locator), own);
    if (!event.picture) {
      run.suggest(event.stepId, fix);
      return;
    }
    if (!admin) return;
    const uploaded = await uploadCapturedPicture(event.picture, setId).catch(
      (err: unknown) => {
        logError('WebTourHubPage.fixPicture', err, { setId });
        return undefined;
      }
    );
    if (!uploaded || (log.current ?? finishedLog.current) !== run) return;
    run.picture(event.stepId, fixKey(fix), { ...uploaded, handBlurred: false });
  };

  const onPortEvent = (event: WebTourPortEvent): boolean => {
    if (!tour || !eventFitsTour(event, tour.steps)) return false;
    if (event.type === 'web-tour/suggest') {
      void onSuggest(event);
      return true;
    }
    setPlay((prev) => reducePlay(prev, event));
    const resumable =
      startedHere.current || !!readSavedRun(setId, uid, tour.version);
    if (!log.current && (event.type !== 'web-tour/step' || !resumable)) {
      return true;
    }
    startedHere.current = true;
    const run = (log.current ??= openRunLog(
      setId,
      uid,
      tour.version,
      event.type === 'web-tour/step' ? event.stepIndex : 0,
      admin
    ));
    if (event.type === 'web-tour/step') {
      exitAt.current = null;
      run.update({ furthest: event.stepIndex });
      run.match(event.stepId, event.match);
    } else if (event.type === 'web-tour/done') {
      exitAt.current = null;
      run.end({ done: true });
      finishedLog.current = run;
      log.current = null;
    } else {
      if (event.type === 'web-tour/exit') exitAt.current = event.stepIndex;
      run.flush();
    }
    return true;
  };
  useWebTourWatch({
    setId,
    enabled: playable,
    protocol: extensionProtocol,
    live: play.kind === 'playing' || play.kind === 'starting',
    epoch: watchEpoch,
    onEvent: onPortEvent,
  });

  const tabTitle = tour ? tour.title || t('webTourHub.untitled') : '';
  useEffect(() => {
    if (tabTitle) document.title = tabTitle;
  }, [tabTitle]);

  useEffect(() => {
    const leave = () => {
      const run = log.current;
      if (!run) return;
      if (exitAt.current === null) run.flush();
      else run.end({ done: false, exit: exitAt.current });
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);

  if (load.kind === 'loading') return <Loader />;
  if (!tour) return <Unavailable />;

  const site = new URL(tour.startUrl).host;
  const resumeAt =
    play.kind === 'closed' || play.kind === 'exited' ? play.index : null;
  const furthest = 'furthest' in play ? play.furthest : -1;
  const current = play.kind === 'playing' ? play.index : null;
  const gate = hubGateOf(extensionProtocol, tour.steps);
  const showPictures = extension !== null && (!playable || gate !== 'play');

  const start = async (stepIndex: number, fresh: boolean) => {
    if (!tour || play.kind === 'starting') return;
    const previous = play;
    const url =
      startUrlAt(tour.steps, stepIndex, tour.startPage) ?? tour.startUrl;
    setPlay({ kind: 'starting' });
    setStartFailed(false);
    if (fresh && log.current) {
      log.current.end({ done: false, exit: Math.max(furthest, 0) });
      log.current = null;
    }
    finishedLog.current = null;
    exitAt.current = null;
    startedHere.current = true;
    setWatchEpoch((n) => n + 1);
    const handoff = buildHandoff(
      setId,
      tour.version,
      tour.title,
      tour.steps,
      pictures ?? new Map(),
      extensionProtocol >= SCORED_MATCH_PROTOCOL,
      extensionProtocol >= CONDITIONS_PROTOCOL,
      extensionProtocol >= OPEN_URL_PROTOCOL,
      extensionProtocol >= PICK_ANY_PROTOCOL
    );
    const result = await startWebTour(
      admin && extensionProtocol >= ADMIN_RUN_PICTURE_PROTOCOL
        ? { ...handoff, adminRun: true }
        : handoff,
      url,
      stepIndex
    );
    if (!result.ok) {
      setStartFailed(true);
      setPlay((prev) =>
        prev.kind !== 'starting'
          ? prev
          : previous.kind === 'idle' || previous.kind === 'failed'
            ? { kind: 'failed', error: result.error }
            : previous
      );
      return;
    }
    log.current ??= openRunLog(setId, uid, tour.version, stepIndex, admin);
    setPlay((prev) =>
      prev.kind === 'starting'
        ? {
            kind: 'playing',
            index: stepIndex,
            furthest: fresh ? stepIndex : Math.max(furthest, stepIndex),
            matches: !fresh && 'matches' in previous ? previous.matches : {},
          }
        : prev
    );
  };

  return (
    <main
      data-print-flow=""
      className="h-screen h-dvh overflow-y-auto bg-white px-4 py-10 pb-16"
    >
      <div className={`mx-auto ${showPictures ? 'max-w-3xl' : 'max-w-2xl'}`}>
        <SectionLabel
          as="p"
          size="xs"
          weight="semibold"
          tracking="wide"
          space="none"
        >
          {t('webTourHub.eyebrow')}
        </SectionLabel>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900 wrap-break-word">
          {tour.title || t('webTourHub.untitled')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {t('webTourHub.summary', { site, count: tour.steps.length })}
        </p>

        <div className="mt-6 border-t border-slate-200 pt-4" aria-live="polite">
          {extension === null ? (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Spinner size="sm" />
              {t('webTourHub.checking')}
            </p>
          ) : playable && gate !== 'play' ? (
            <NeedsUpdate
              canUpdate={gate === 'update-now'}
              onUpdated={() => void pingExtension().then(setExtension)}
            />
          ) : playable ? (
            <>
              {wantsStart &&
                pictures !== null &&
                play.kind !== 'playing' &&
                play.kind !== 'starting' && (
                  <AutoStart
                    onStart={() => {
                      setWantsStart(false);
                      void start(0, true);
                    }}
                  />
                )}
              <PlayControls
                play={play}
                resumeAt={resumeAt}
                picturesReady={pictures !== null}
                startFailed={startFailed}
                onStart={(index, fresh) => void start(index, fresh)}
              />
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-700">
                {extension.kind === 'none'
                  ? t('webTourHub.noExtension')
                  : extension.protocol < WEB_TOUR_PROTOCOL
                    ? t('webTourHub.oldExtension')
                    : t('webTourHub.wrongProfile')}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {extension.kind === 'none' && storeId && (
                  // no-tour-anchor: the /tour page is outside the board, where live tours never run
                  <a
                    href={`https://chromewebstore.google.com/detail/${storeId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark"
                  >
                    {t('webTourHub.getExtension')}
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
                <a
                  href={tour.startUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sm font-semibold text-brand-blue-primary hover:underline"
                >
                  {t('webTourHub.openSite', { site })}
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}
        </div>

        {showPictures ? (
          <div className="mt-8">
            <StepsView
              steps={viewSteps}
              pictures={viewPictures}
              labels={stepsLabels}
              walkthrough={StepsWalkthrough}
              print={{
                title: tour.title || t('webTourHub.untitled'),
                subtitle: t('webTourHub.summary', {
                  site,
                  count: viewSteps.length,
                }),
              }}
            />
          </div>
        ) : (
          <ol className="mt-6 divide-y divide-slate-200 border-t border-slate-200">
            {tour.steps.map((step, i) => {
              const done = play.kind === 'done' || i < furthest;
              const isCurrent = current === i;
              return (
                <li
                  key={step.id}
                  aria-current={isCurrent ? 'step' : undefined}
                  className="flex gap-3 py-3"
                >
                  <span className="mt-0.5 w-6 shrink-0 text-sm font-semibold text-slate-500">
                    {done ? (
                      <CheckCircle2
                        className="w-4 h-4 text-emerald-600"
                        aria-label={t('webTourHub.stepDone')}
                      />
                    ) : (
                      `${i + 1}.`
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm ${isCurrent ? 'font-semibold text-slate-900' : 'text-slate-800'}`}
                    >
                      {step.label?.trim()
                        ? step.label
                        : t('webTourHub.untitledStep')}
                      {isCurrent && (
                        <span className="ml-2 text-xs font-semibold text-brand-blue-primary">
                          {t('webTourHub.currentStep')}
                        </span>
                      )}
                    </p>
                    {step.text?.trim() && (
                      <p className="mt-0.5 whitespace-pre-line text-sm text-slate-600">
                        {step.text}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </main>
  );
};

const RELOAD_WAIT_MS = 3000;

const NeedsUpdate: React.FC<{
  canUpdate: boolean;
  onUpdated: () => void;
}> = ({ canUpdate, onUpdated }) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExtensionUpdateStatus | null>(null);
  if (!canUpdate) {
    return (
      <p className="text-sm text-slate-700">{t('webTourHub.needsUpdate')}</p>
    );
  }
  const update = async () => {
    setBusy(true);
    setResult(null);
    const got = await updateExtension();
    if (got === 'available' || got === null) {
      window.setTimeout(() => {
        setBusy(false);
        onUpdated();
      }, RELOAD_WAIT_MS);
      return;
    }
    setBusy(false);
    setResult(got);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-700">
        {t('webTourHub.needsUpdateShort')}
      </p>
      {result && (
        <p className="text-sm text-slate-700">
          {result === 'none'
            ? t('webTourHub.upToDate')
            : t('webTourHub.updateLater')}
        </p>
      )}
      {/* no-tour-anchor: the /tour page is outside the board, where live tours never run */}
      <Button
        type="button"
        disabled={busy}
        onClick={() => void update()}
        textCase="sentence"
      >
        {busy ? (
          <Spinner size="sm" />
        ) : (
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
        )}
        {t('webTourHub.updateNow')}
      </Button>
    </div>
  );
};

const PlayControls: React.FC<{
  play: HubPlay;
  resumeAt: number | null;
  picturesReady: boolean;
  startFailed: boolean;
  onStart: (index: number, fresh: boolean) => void;
}> = ({ play, resumeAt, picturesReady, startFailed, onStart }) => {
  const { t } = useTranslation();
  const button =
    'inline-flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark disabled:opacity-50';
  if (play.kind === 'playing') {
    return <p className="text-sm text-slate-700">{t('webTourHub.playing')}</p>;
  }
  const status = startFailed
    ? t('webTourHub.startFailed')
    : play.kind === 'closed'
      ? t('webTourHub.closed')
      : play.kind === 'exited'
        ? t('webTourHub.exited')
        : play.kind === 'done'
          ? t('webTourHub.done')
          : null;
  return (
    <div className="space-y-3">
      {status && <p className="text-sm text-slate-700">{status}</p>}
      <div className="flex flex-wrap gap-2">
        {resumeAt !== null && (
          // no-tour-anchor: the tour page runs outside the board, where live tours can't run
          <Button
            type="button"
            disabled={!picturesReady}
            onClick={() => onStart(resumeAt, false)}
            textCase="sentence"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            {t('webTourHub.resume', { number: resumeAt + 1 })}
          </Button>
        )}
        {/* no-tour-anchor: the tour page runs outside the board, where live tours can't run */}
        <button
          type="button"
          disabled={play.kind === 'starting' || !picturesReady}
          onClick={() =>
            onStart(0, play.kind !== 'idle' && play.kind !== 'failed')
          }
          className={
            resumeAt !== null
              ? 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'
              : button
          }
        >
          {play.kind === 'starting' ? (
            <Spinner size="sm" />
          ) : (
            <Play className="w-4 h-4" aria-hidden="true" />
          )}
          {play.kind === 'idle' ||
          play.kind === 'starting' ||
          play.kind === 'failed'
            ? t('webTourHub.start')
            : t('webTourHub.startOver')}
        </button>
      </div>
    </div>
  );
};

export default WebTourHubPage;
